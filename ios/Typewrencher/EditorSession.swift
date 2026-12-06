import UIKit
import WebKit

// The one open document and the page that edits it. Phase 2a: reopen the last document (or start untitled.txt) when the
// page is ready, save what is typed, and switch, create and rename documents in the app's Documents folder, which the
// files drawer lists. Export comes in a later step. Behavior follows mac/Typewrencher/EditorSession.swift, without the
// AppKit parts.
final class EditorSession {
    static let shared = EditorSession()

    weak var web: WKWebView?
    private var store: DocumentStore
    private var held: [URL] = []       // folders access has been started for; kept while they are the documents folder or hold the open file
    private var picker: NSObject?       // the folder or file picker, held while it is showing (its delegate is weak)
    private var fileAccess: URL?        // a file picked with Open, whose own access is kept while it is the open file
    private var launchNotice: String?   // said once the page is ready: the chosen folder could not be reached
    private var launched = false
    private var filesOpen = false
    private(set) var fileURL: URL?
    private(set) var text = ""
    private var savedText = ""          // what is in the file now
    private var saveWork: DispatchWorkItem?
    private var saveFailure: String?    // why the last save failed, until a save of this file works
    private var leaving: URL?           // the file just left, until the page shows the new one: late typing belongs to it
    private var operations: [() async -> Void] = []
    private var operating = false
    private var filesRequest = 0        // the newest request for the drawer's list; an older answer that arrives late is dropped
    private var watcher: OpenFileWatcher?   // tells us when another app changes, moves or deletes the open file
    private var outsideCheckQueued = false  // a look at the open file is already waiting its turn
    private var openFileID: NSObjectProtocol?   // what identifies the open file whatever it is called, to find it after a rename
    private var movedHint: URL?             // where the watcher says the open file went
    private static let saveDelay = 0.4  // seconds after the page's (already debounced) textChanged

    private var name: String { fileURL.map { DocumentStore.displayName($0) } ?? "" }

    // At launch the chosen folder, if one was remembered and can still be reached; otherwise the app's own folder.
    init() {
        if let folder = ChosenFolder.resolve() {
            held = [folder]
            store = DocumentStore(folder: folder)
        } else {
            store = DocumentStore()
            if ChosenFolder.isRemembered {
                // The bookmark is kept: an unavailable drive or a folder that is back later works again. Until then the
                // app's own folder is used, and the person is told.
                launchNotice = Self.lostNotice(ChosenFolder.rememberedName)
            }
        }
    }

    // The page has started (bridge message "ready"). The first time, show the last document or a new one; if the
    // page reloads and says ready again, show the document that is already open.
    func pageReady() {
        filesOpen = false   // a reloaded page says again whether its drawer is open
        if !launched {
            launched = true
            launch()
        } else {
            push()
        }
    }

    private func launch() {
        perform {
            // openNow() already says why when the last file cannot be read, so no second message here: it would hide the reason.
            if let last = self.store.lastFile, await self.openNow(last) {} else { await self.createUntitledDocument() }
            if let notice = self.launchNotice { self.launchNotice = nil; self.notify(notice) }
        }
    }

    // MARK: One operation at a time

    // Everything that reads or writes files, or changes which file is open, runs here: in turn, each after the one before
    // it has finished. While an operation waits for a file the page stays free (file access is off the main thread), so
    // typing during that wait can happen; the operations settle() before they switch files so none of it is lost.
    private func perform(_ operation: @escaping () async -> Void) {
        operations.append(operation)
        runNextOperation()
    }

    private func runNextOperation() {
        guard !operating, !operations.isEmpty else { return }
        operating = true
        let operation = operations.removeFirst()
        Task {
            await operation()
            self.operating = false
            self.runNextOperation()
        }
    }

    // MARK: Opening and creating

    // The one way to open a file (the drawer, New): in turn with other operations, take the page's current text,
    // save the current file, read the new one, then show it. On any failure the current file stays open and the
    // person is told why.
    func switchTo(_ target: URL, then done: ((Bool) -> Void)? = nil) {
        perform {
            _ = await self.currentText()
            let opened = await self.openNow(target)
            done?(opened)
        }
    }

    // The page's drawer asked to open a file by its name (bridge message "openFile").
    func openFile(named name: String) {
        guard !name.contains("/"), !name.isEmpty else { return }
        switchTo(store.folder.appendingPathComponent(name))
    }

    // The switch itself, for use inside an operation.
    @discardableResult
    private func openNow(_ target: URL, createdUntitled: Bool = false) async -> Bool {
        let url = target.standardizedFileURL
        if url == fileURL { push(); return true }
        if fileURL != nil { guard await settle() else { return false } }
        let newText: String
        do {
            newText = try await FileAccess.read(url)
        } catch {
            notify("Typewrencher couldn\u{2019}t open \(DocumentStore.displayName(url)): \(Self.reason(error)).")
            return false
        }
        // The read may have taken a while (a file that has to be downloaded) and the page stayed free to type in, so what
        // was typed meanwhile is saved to the file being left before this one replaces it. Nothing awaits from here to the
        // end of the switch, so nothing can be typed in between.
        if fileURL != nil { guard await settle() else { return false } }
        let old = fileURL
        fileURL = url
        text = newText
        savedText = newText
        if createdUntitled { store.setUntitled(url, true) }
        releaseFileAccessIfLeft()
        releaseUnusedFolders()
        if saveFailure != nil { saveFailure = nil; notify("") }   // the failing file was left; its notice no longer applies
        // Typing the page has not yet handed over belongs to the file just left, until the page shows this one.
        leaving = old
        store.remember(url)
        watch(url)
        noteOpenFileIdentity()
        push(newText: true)
        // An empty untitled file the person walked away from is removed before the list is sent, so it is not listed.
        if let old { await store.removeIfEmptyUntitled(old) }
        sendFiles()
        return true
    }

    // The "+" button: a new untitled file, after the current one is saved. A blank untitled page is not replaced.
    func newDocument() {
        perform {
            _ = await self.currentText()
            if let url = self.fileURL, self.store.isUntitled(url), self.text.isEmpty, self.savedText.isEmpty { return }
            guard await self.settle() else { return }
            await self.createUntitledDocument()
        }
    }

    private func createUntitledDocument() async {
        do {
            let url = try await store.createUntitled()
            await openNow(url, createdUntitled: true)
        } catch {
            notify("Typewrencher couldn\u{2019}t create a document: \(Self.reason(error)).")
        }
    }

    // Asks the page for the text it has this moment (the page sends changes with a short delay).
    private func currentText() async -> String {
        guard let web, launched else { return text }
        let file = fileURL
        // The completion-handler form, not the async one: a page that answers undefined or null would trap the async form.
        let result: Any? = await withCheckedContinuation { continuation in
            web.evaluateJavaScript("window.TypewrencherHost && window.TypewrencherHost.getText()") { result, _ in
                continuation.resume(returning: result)
            }
        }
        if let newText = result as? String, fileURL == file, leaving == nil { text = newText }
        return text
    }

    // Saves until what the page holds is what the file holds, so that nothing typed while an operation was waiting on a
    // file is lost by what the operation does next (switching files, renaming, changing folder). False if it could not be
    // saved, or the page would not hold still; the operation then stops and the text stays on the page.
    private func settle() async -> Bool {
        guard fileURL != nil else { return true }
        for _ in 0..<20 {
            _ = await currentText()
            guard await saveNow() else { return false }
            if text == savedText { return true }
        }
        return false
    }

    // MARK: Renaming

    // The page's name field: rename the file in its folder. A refused rename sends the old name back to the page,
    // says why on the notice line, and replies with an error (the reply to the page's message).
    func rename(to raw: String, reply: @escaping (String?) -> Void) {
        perform {
            reply(await self.renameNow(raw))
        }
    }

    // The reply to the page: nil when done (or nothing to do), else a short reason.
    private func renameNow(_ raw: String) async -> String? {
        guard let url = fileURL else { return nil }
        let clean = DocumentStore.cleanName(raw)
        guard !clean.isEmpty, clean != name else { push(); return nil }   // nothing to rename
        let target = url.deletingLastPathComponent().appendingPathComponent(clean + ".txt").standardizedFileURL   // the file's own folder
        let caseOnly = target.path.lowercased() == url.path.lowercased()   // "poem" to "Poem"
        if !caseOnly, FileManager.default.fileExists(atPath: target.path) {
            push()
            notify("A file named \(clean) already exists.")
            return "exists"
        }
        guard await settle() else { push(); return "save failed" }
        do {
            try await FileAccess.move(url, to: target, caseOnly: caseOnly, presenter: watcher)
        } catch {
            push()
            notify("Typewrencher couldn\u{2019}t rename \(name): \(Self.reason(error)).")
            return "failed"
        }
        store.setUntitled(url, false)   // a named file is kept even when empty
        fileURL = target
        store.remember(target)
        watch(target)
        noteOpenFileIdentity()
        push()
        sendFiles()
        return nil
    }

    // MARK: Saving

    // The page sent new text (bridge message "textChanged", about 300 ms after typing stops): write it a moment later.
    func textChanged(_ newText: String) {
        if let old = leaving {
            // Typed into the file just left, before the page showed the new one: it belongs there, unless that file
            // is gone, which a late write must not bring back.
            if FileManager.default.fileExists(atPath: old.path), !ChosenFolder.isInTrash(old) {
                Task { try? await FileAccess.write(newText, to: old) }   // writes keep the order they were asked for
            }
            return
        }
        text = newText
        scheduleSave()
    }

    // Writes the newest text a moment from now. A save is an operation like any other, so it never overlaps a switch or a rename.
    private func scheduleSave() {
        saveWork?.cancel()
        let work = DispatchWorkItem { [weak self] in self?.perform { _ = await self?.saveNow() } }
        saveWork = work
        DispatchQueue.main.asyncAfter(deadline: .now() + Self.saveDelay, execute: work)
    }

    struct MovedOrDeleted: LocalizedError {
        var errorDescription: String? { "it was moved or deleted outside Typewrencher" }
    }

    // Writes the newest text if it differs from the file. When writing fails the reason stays on the notice line
    // (sticky) until a save of this file works, and the text stays in the page. A file moved or deleted outside
    // the app (in the Files app, say) is not recreated, so a file the person removed does not come back on its own.
    @discardableResult
    func saveNow() async -> Bool {
        saveWork?.cancel(); saveWork = nil
        guard let url = fileURL, text != savedText else { return true }
        let saving = text   // what is being written; more may be typed while the write runs, and the next save writes that
        do {
            // A file the person deleted in the Files app is moved to Recently Deleted and the URL we hold can follow it there;
            // new text must not be written into the trash, where it would be emptied away in about 30 days. It stays unsaved,
            // on the page, and is kept as a new file in the app's folder when the app notices (leaveFolderIfLost).
            guard FileManager.default.fileExists(atPath: url.path), !ChosenFolder.isInTrash(url) else { throw MovedOrDeleted() }
            try await FileAccess.write(saving, to: url, presenter: watcher)
            savedText = saving
            noteOpenFileIdentity()   // the swap in a save makes a new file
            if saveFailure != nil {
                saveFailure = nil
                notify("")
            }
            return true
        } catch {
            let reason = Self.reason(error)
            saveFailure = reason
            notify("Typewrencher couldn\u{2019}t save \(name): \(reason). Your text is still on the page; Export keeps a copy.", sticky: true)
            if error is MovedOrDeleted { openFileMayHaveChanged() }   // the watcher may have missed it: find out where the file went
            return false
        }
    }

    // The app is leaving the foreground (locked, switched away, closed): save what is on the page right now, even
    // text typed in the last 300 ms that the page has not sent yet. Saves what is already known first, then asks
    // the page, inside a background task so iOS does not suspend the app halfway.
    func saveBeforeLeaving() {
        guard fileURL != nil else { return }
        // The background task starts first, before anything waits, so iOS keeps the app running until both saves are done.
        // The identifier only exists after beginBackgroundTask returns, but its expiration handler needs it too; a plain
        // variable captured by that handler and assigned afterwards is what Swift's concurrency checking rejects.
        let task = BackgroundTask()
        task.id = UIApplication.shared.beginBackgroundTask { UIApplication.shared.endBackgroundTask(task.id) }
        perform {
            await self.saveNow()               // what is already known first, in case the page does not answer in time
            _ = await self.currentText()       // then what the page holds this moment
            await self.saveNow()
            UIApplication.shared.endBackgroundTask(task.id)
        }
    }

    // Holds the identifier of the background task saveBeforeLeaving starts, so the closures share one value.
    private final class BackgroundTask {
        var id = UIBackgroundTaskIdentifier.invalid
    }

    // MARK: Changes from outside

    // Remembers what identifies the open file, so it can be found again if it is renamed while the app is away.
    private func noteOpenFileIdentity() {
        openFileID = fileURL.flatMap { FileAccess.identity(of: $0) }
    }

    // Watches the file that is open, and no other. The watcher only says that something may have changed; the look below decides.
    private func watch(_ url: URL?) {
        watcher?.stop()
        watcher = nil
        movedHint = nil
        guard let url else { return }
        let new = OpenFileWatcher(url: url) { [weak self] movedTo in
            // On the presenter's own queue. A deletion is announced before it happens, so the look comes a moment later; several
            // reports in a burst become one look (openFileMayHaveChanged).
            Task { @MainActor in
                try? await Task.sleep(for: .milliseconds(400))
                if let movedTo { self?.movedHint = movedTo }
                self?.openFileMayHaveChanged()
            }
        }
        new.start()
        watcher = new
    }

    // The open file may have been changed, moved or deleted by another app, or the app came back to the foreground. One look at
    // a time is waiting in the queue: a request that arrives while one is waiting adds nothing.
    private func openFileMayHaveChanged() {
        guard launched, fileURL != nil, !outsideCheckQueued else { return }
        outsideCheckQueued = true
        perform {
            self.outsideCheckQueued = false
            await self.lookAtOpenFile()
        }
    }

    // The Mac app's rule (fileChangedOnDisk): the app's own saves read back as what is already saved and are ignored; an outside
    // change reloads the page unless the person has typed since the last save, in which case their text is kept (the next save
    // writes it over the outside change) and the notice line says so. Nothing is ever merged.
    private func lookAtOpenFile() async {
        guard let url = fileURL else { return }
        guard FileManager.default.fileExists(atPath: url.path), !ChosenFolder.isInTrash(url) else {
            if let renamed = await whereDidItGo(url) { return await followRename(from: url, to: renamed) }
            return await fileIsGone(url)
        }
        noteOpenFileIdentity()   // another app may have replaced the file, which gives it a new identity
        let disk: String
        do { disk = try await FileAccess.read(url, presenter: watcher) } catch { return }   // unreadable right now; the next save says why
        guard disk != savedText else { return }
        _ = await currentText()
        guard url == fileURL else { return }
        if text == disk { savedText = disk; return }   // the person's text and the outside text are the same
        if text != savedText {
            savedText = disk   // the file holds the outside text now; the person's text differs from it, so the next save writes theirs
            scheduleSave()
            notify("Typewrencher kept your changes; the file was also changed elsewhere.")
        } else {
            text = disk
            savedText = disk
            push(newText: true, outside: true)
            sendFiles()
        }
    }

    // The open file is no longer at its address. If it was only renamed (it is a .txt file in the same folder, found by the
    // watcher's report or, when the app was away, by the file's identity), this is where it is now; nil if it was deleted, put in
    // the trash, or moved out of the folder.
    private func whereDidItGo(_ old: URL) async -> URL? {
        let folder = old.deletingLastPathComponent()
        func usable(_ candidate: URL) -> Bool {
            candidate.pathExtension.lowercased() == "txt" && !ChosenFolder.isInTrash(candidate)
                && FileManager.default.fileExists(atPath: candidate.path)
                && DocumentStore.sameFolder(candidate.deletingLastPathComponent(), folder)
        }
        let hint = movedHint
        movedHint = nil
        if let hint, usable(hint) { return hint.standardizedFileURL }
        guard !ChosenFolder.isInTrash(old), let identity = openFileID else { return nil }
        if let found = await FileAccess.textFile(withIdentifier: identity, in: folder), usable(found) { return found.standardizedFileURL }
        return nil
    }

    // The open file was renamed outside the app (in the Files app, say): the app keeps editing the same file under its new name.
    // The text, the unsaved typing and the undo history are untouched; the page shows the new name. The file may also have been
    // changed while it was away, so it is looked at again under its new name.
    private func followRename(from old: URL, to new: URL) async {
        let oldName = DocumentStore.displayName(old), newName = DocumentStore.displayName(new)
        store.setUntitled(old, false)   // a renamed file is kept even when empty, as with a rename in the app
        fileURL = new
        store.remember(new)
        watch(new)
        noteOpenFileIdentity()
        if saveFailure != nil { saveFailure = nil; notify("") }   // a save that failed because the file was not where it had been
        if text != savedText { scheduleSave() }   // typing that a save missed while the file was away from its address is saved now
        push()
        sendFiles()
        notify("\u{201c}\(oldName)\u{201d} was renamed to \u{201c}\(newName)\u{201d} outside Typewrencher.")
        await lookAtOpenFile()
    }

    // The open file was moved, renamed or deleted outside the app. A file deleted in the Files app goes to Recently Deleted, where
    // the URL we hold can follow it, so that counts as gone as well; nothing is ever written into the trash. Text typed since the
    // last save is kept as a new file in the documents folder (the app's own folder if that cannot be reached), then the app moves
    // to another document and says so. If the text cannot be kept, the app stays where it is and says why.
    private func fileIsGone(_ url: URL) async {
        let name = DocumentStore.displayName(url)
        _ = await currentText()
        guard url == fileURL else { return }
        var copy: URL?
        if text != savedText {
            let place = ChosenFolder.isReachable(store.folder) ? store : DocumentStore()
            do {
                copy = try await place.createFile(named: name, text: text)
            } catch {
                notify("\u{201c}\(name)\u{201d} was moved or deleted outside Typewrencher, and Typewrencher couldn\u{2019}t keep your text elsewhere: \(Self.reason(error)). Your text is still on the page; Export keeps a copy.", sticky: true)
                return
            }
        }
        saveWork?.cancel(); saveWork = nil
        watch(nil)
        fileURL = nil; text = ""; savedText = ""
        if let copy { await openNow(copy) } else { await openFirstDocument() }
        let note = "\u{201c}\(name)\u{201d} was moved or deleted outside Typewrencher."
        notify(copy.map { kept in
            // The old name is free again when the file was moved away, so the copy usually takes it.
            DocumentStore.displayName(kept) == name ? note + " Your latest text was saved again under the same name."
                : note + " A copy of your latest text is in the folder as \u{201c}\(DocumentStore.displayName(kept))\u{201d}."
        } ?? note, sticky: true)
    }

    // MARK: Export

    // The page's Export button (bridge message "export"): a copy of the text as a .txt file, handed to the system share
    // sheet, which is the one exit from the writing surface the project accepts (iOS has no other way to save a copy
    // somewhere the person chooses). The reply is nil once the copy was shared or saved, "declined" if the sheet was
    // closed without choosing anything (the page then says nothing), or a short reason if the file could not be made.
    func export(filename: String, data: String, reply: @escaping (String?) -> Void) {
        let name = (filename as NSString).lastPathComponent
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        let file = folder.appendingPathComponent(name.isEmpty ? "title.txt" : name)
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            try Data(data.utf8).write(to: file, options: .atomic)
        } catch {
            return reply("failed: \(Self.reason(error))")
        }
        guard let top = Self.topViewController() else {
            try? FileManager.default.removeItem(at: folder)
            return reply("failed: nothing to show the share sheet on")
        }
        let sheet = UIActivityViewController(activityItems: [file], applicationActivities: nil)
        sheet.completionWithItemsHandler = { _, completed, _, error in
            try? FileManager.default.removeItem(at: folder)
            if let error { reply("failed: \(Self.reason(error))") } else { reply(completed ? nil : "declined") }
        }
        // On an iPad the sheet is a popover; anchor it near the top, where the Export button is.
        if let popover = sheet.popoverPresentationController, let view = top.view {
            popover.sourceView = view
            popover.sourceRect = CGRect(x: view.bounds.maxX - 120, y: view.safeAreaInsets.top + 40, width: 1, height: 1)
            popover.permittedArrowDirections = .up
        }
        top.present(sheet, animated: true)
    }

    private static func topViewController() -> UIViewController? {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        let scene = scenes.first { $0.activationState == .foregroundActive } ?? scenes.first
        var top = scene?.keyWindow?.rootViewController
        while let presented = top?.presentedViewController { top = presented }
        return top
    }

    // MARK: Opening a file from anywhere

    // The page's Open button (bridge message "open"): show the system file picker for one .txt. The file opens and saves
    // where it is, in turn with other operations like any switch. Backing out changes nothing and says nothing.
    func chooseFile() {
        guard picker == nil, let top = Self.topViewController() else { return }
        let chooser = FilePicker { [weak self] file in
            self?.picker = nil
            if let file { self?.openPicked(file) }
        }
        picker = chooser
        chooser.present(on: top)
    }

    private func openPicked(_ file: URL) {
        let started = file.startAccessingSecurityScopedResource()
        perform {
            _ = await self.currentText()
            if await self.openNow(file) {
                self.fileAccess = started ? file : nil   // kept for as long as this is the open file
            } else if started {
                file.stopAccessingSecurityScopedResource()
            }
        }
    }

    // Ends the access given for a file picked with Open once another file is the open one.
    private func releaseFileAccessIfLeft() {
        guard let access = fileAccess, access.standardizedFileURL != fileURL?.standardizedFileURL else { return }
        access.stopAccessingSecurityScopedResource()
        fileAccess = nil
    }

    // MARK: Choosing the documents folder

    // The drawer's "Choose folder" button (bridge message "chooseFolder"): show the system folder picker. Backing out
    // changes nothing and says nothing. Choosing the app's own folder goes back to the default.
    func chooseFolder() {
        guard picker == nil, let top = Self.topViewController() else { return }
        let chooser = FolderPicker { [weak self] folder in
            self?.picker = nil
            if let folder { self?.folderChosen(folder) }
        }
        picker = chooser
        chooser.present(on: top)
    }

    // The folder the picker returned becomes the documents folder, in turn with other operations: the open document is
    // saved first (if that fails nothing changes), then the app moves to a document in the new folder and says so. Access
    // to the folder the open document was in is kept until it is left.
    private func folderChosen(_ folder: URL) {
        let started = folder.startAccessingSecurityScopedResource()
        let isAppFolder = DocumentStore.sameFolder(folder, DocumentStore.appFolder)
        if !isAppFolder && !started {
            return notify("Typewrencher couldn\u{2019}t get access to \(folder.lastPathComponent).")
        }
        let endAccess = { if started { folder.stopAccessingSecurityScopedResource() } }
        perform {
            guard await self.settle() else { endAccess(); return }
            if isAppFolder {
                ChosenFolder.clear()
                endAccess()
            } else {
                do { try ChosenFolder.save(folder) } catch {
                    endAccess()
                    self.notify("Typewrencher couldn\u{2019}t remember \(folder.lastPathComponent): \(Self.reason(error)).")
                    return
                }
                self.hold(folder)
            }
            await self.switchStore(to: isAppFolder ? DocumentStore() : DocumentStore(folder: folder))
        }
    }

    // Moves to a document in the new documents folder and tells the person where the earlier ones are.
    private func switchStore(to new: DocumentStore) async {
        let old = store
        store = new
        guard !DocumentStore.sameFolder(old.folder, new.folder) else {   // the same folder chosen again
            releaseUnusedFolders()
            return sendFiles()
        }
        await openFirstDocument()
        releaseUnusedFolders()
        sendFiles()
        if new.isAppFolder {   // so the folder left was a chosen one
            notify("Now using the Typewrencher folder. Your documents in \u{201c}\(old.folderLabel)\u{201d} are still there.")
        } else {
            let earlier = old.isAppFolder ? "the Typewrencher folder in Files" : "\u{201c}\(old.folderLabel)\u{201d}"
            notify("Now using \u{201c}\(new.folderLabel)\u{201d}. Your earlier documents are still in \(earlier).")
        }
    }

    // The document to show in a folder just switched to: the one open there last, else the newest .txt, else a new
    // untitled file. A file that cannot be read is skipped (openNow says why), up to five of them.
    private func openFirstDocument() async {
        var candidates: [URL] = []
        if let last = store.lastFile { candidates.append(last) }
        for file in await store.textFiles() {
            let url = store.folder.appendingPathComponent(file.name)
            if !candidates.contains(url) { candidates.append(url) }
        }
        for url in candidates.prefix(5) {
            if await openNow(url) { return }
        }
        await createUntitledDocument()
    }

    // Remembers a folder access was started for. A folder already held is not held twice: the extra start is ended.
    private func hold(_ folder: URL) {
        if held.contains(where: { DocumentStore.sameFolder($0, folder) }) {
            folder.stopAccessingSecurityScopedResource()
        } else {
            held.append(folder)
        }
    }

    // Ends access to every held folder that is neither the documents folder nor the one the open file is in.
    private func releaseUnusedFolders() {
        let fileFolder = fileURL?.deletingLastPathComponent()
        held.removeAll { folder in
            let needed = DocumentStore.sameFolder(folder, store.folder) || (fileFolder.map { DocumentStore.sameFolder(folder, $0) } ?? false)
            if !needed { folder.stopAccessingSecurityScopedResource() }
            return !needed
        }
    }

    // MARK: The files drawer

    // The page's drawer opened or closed (bridge message "files"): while it is open, send the list.
    func filesDrawer(open: Bool) {
        filesOpen = open
        if open { sendFiles() }
    }

    // The app came back to the foreground: files may have been added, moved or deleted in the Files app.
    // If the documents folder is gone (deleted, in Recently Deleted, an unplugged drive) the app moves to its own folder.
    func refreshFiles() {
        if !leaveFolderIfLost() {
            sendFiles()
            openFileMayHaveChanged()   // changes made without file coordination, or while the app was suspended, are seen here
        }
    }

    private static func lostNotice(_ name: String?) -> String {
        let folder = name.map { "\u{201c}\($0)\u{201d}" } ?? "The folder you chose"
        return "\(folder) was deleted or can\u{2019}t be reached, so Typewrencher is using its own folder. Choose a folder again to go back."
    }

    // True if the documents folder was lost and the app is moving to its own folder. The open document's text is never
    // dropped: if it could not be saved (its file went with the folder), it is first kept as a file in the app's folder.
    private func leaveFolderIfLost() -> Bool {
        guard launched, !store.isAppFolder, !ChosenFolder.isReachable(store.folder) else { return false }
        let lostName = store.folderLabel
        perform {
            // Decided again here: the check above ran when the app came back to the foreground, and by now an earlier
            // run of this (the app can come back more than once while file work is waiting) may have moved the app to its own folder.
            guard !self.store.isAppFolder, !ChosenFolder.isReachable(self.store.folder) else { return }
            _ = await self.currentText()
            var kept: String?
            if let url = self.fileURL, self.text != self.savedText {
                do {
                    let copy = try await DocumentStore().createFile(named: DocumentStore.displayName(url), text: self.text)
                    self.savedText = self.text   // it is saved, in the new place
                    kept = copy.deletingPathExtension().lastPathComponent
                } catch {
                    // Not even that worked: stay where we are, the text is still on the page, and say so.
                    self.notify("Typewrencher couldn\u{2019}t reach \u{201c}\(lostName)\u{201d}, and couldn\u{2019}t keep your text elsewhere: \(Self.reason(error)). Your text is still on the page; Export keeps a copy.", sticky: true)
                    return
                }
            }
            self.store = DocumentStore()   // the bookmark stays: a folder that comes back works again at the next launch
            await self.openFirstDocument()
            self.releaseUnusedFolders()
            self.sendFiles()
            let note = Self.lostNotice(lostName)
            self.notify(kept.map { note + " A copy of your latest text is in the Typewrencher folder as \u{201c}\($0)\u{201d}." } ?? note)
        }
        return true
    }

    // Sends the page the .txt files in the Documents folder (TypewrencherHost.setFiles). The listing is read off the main
    // thread, so the page gets it a moment later; if another list was asked for meanwhile, this older one is dropped.
    private func sendFiles() {
        guard launched, filesOpen, web != nil, fileURL != nil else { return }
        filesRequest += 1
        let request = filesRequest
        let listed = store
        Task {
            let found = await listed.textFiles()
            guard request == self.filesRequest, self.filesOpen, let web = self.web, let file = self.fileURL else { return }
            let files = found.map { ["name": $0.name, "modified": ($0.modified.timeIntervalSince1970 * 1000).rounded()] as [String: Any] }
            // The open file is highlighted only if it is in the listed folder (a file in another folder may share a name).
            let inListedFolder = DocumentStore.sameFolder(file.deletingLastPathComponent(), listed.folder)
            let state: [String: Any] = ["access": "granted", "folder": listed.folderLabel, "path": listed.displayPath,
                                        "current": inListedFolder ? file.lastPathComponent : "", "files": files,
                                        "trash": false,          // this app has no Trash for its files: the page draws no trash buttons
                                        "chooseFolder": true]    // and it can show a folder picker: the page draws the Choose folder button
            guard let json = try? JSONSerialization.data(withJSONObject: state), let js = String(data: json, encoding: .utf8) else { return }
            Self.deliverFiles(js, to: web)
        }
    }

    // A plain function, so the call to evaluateJavaScript is not in an async context (where Swift would suggest its async form,
    // which throws and has no use here: the page answers nothing).
    private static func deliverFiles(_ js: String, to web: WKWebView) {
        web.evaluateJavaScript("window.TypewrencherHost && window.TypewrencherHost.setFiles && window.TypewrencherHost.setFiles(\(js))")
    }

    // MARK: Showing things in the page

    // Shows the open document in the page (TypewrencherHost.setDocument sends nothing back).
    private func push(newText: Bool = false, outside: Bool = false) {
        guard let web, let url = fileURL else { return }
        var args: [String: Any] = ["text": text, "name": DocumentStore.displayName(url)]
        if outside { args["keepView"] = true }   // a change from another app: the page does not leave Performance view for it
        guard let json = try? JSONSerialization.data(withJSONObject: args), let js = String(data: json, encoding: .utf8) else { return }
        web.evaluateJavaScript("window.TypewrencherHost && window.TypewrencherHost.setDocument(\(js))") { _, _ in
            // A new file's text must not be undoable back to the previous file's.
            if newText { web.undoManager?.removeAllActions() }
            self.leaving = nil   // the page shows this file now
        }
    }

    // A short message on the page's notice line (no alerts in the app).
    func notify(_ message: String, sticky: Bool = false) {
        guard let web, let json = try? JSONSerialization.data(withJSONObject: [message]), let js = String(data: json, encoding: .utf8) else { return }
        web.evaluateJavaScript("window.TypewrencherHost && window.TypewrencherHost.notify(\(js)[0], { sticky: \(sticky) })")
    }

    private static func reason(_ error: Error) -> String {
        let nsError = error as NSError
        if nsError.domain == NSCocoaErrorDomain, [257, 513].contains(nsError.code) { return "no permission" }
        if nsError.domain == NSCocoaErrorDomain, [4, 260].contains(nsError.code) { return "the file is missing" }
        let text = error.localizedDescription
        return text.hasSuffix(".") ? String(text.dropLast()) : text
    }
}
