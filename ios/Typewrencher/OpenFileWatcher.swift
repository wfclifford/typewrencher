import Foundation

// Watches the open file for changes made by other apps and processes (the Files app, iCloud, another app that has the
// file open), through NSFilePresenter. It only says that something may have changed; EditorSession then looks at the file
// and decides, by the same rule as the Mac app. The app's own coordinated saves, reads and renames of the open file pass
// this object to the coordinator as the originator (see FileAccess), so they are not reported back as outside changes.
// Changes made without file coordination are not always reported; the app also looks when it returns to the foreground.
nonisolated final class OpenFileWatcher: NSObject, NSFilePresenter {
    let presentedItemURL: URL?
    let presentedItemOperationQueue: OperationQueue = {
        let queue = OperationQueue()
        queue.name = "Typewrencher.openfile.presenter"
        queue.maxConcurrentOperationCount = 1
        return queue
    }()

    private let somethingChanged: @Sendable (URL?) -> Void

    // `somethingChanged` is called on the presenter's own queue, for a change to the file's contents or details, for the file
    // being moved or renamed (with the file's new address), and for the file being deleted (with none).
    init(url: URL, somethingChanged: @escaping @Sendable (URL?) -> Void) {
        presentedItemURL = url
        self.somethingChanged = somethingChanged
        super.init()
    }

    func start() { NSFileCoordinator.addFilePresenter(self) }
    func stop() { NSFileCoordinator.removeFilePresenter(self) }

    func presentedItemDidChange() { somethingChanged(nil) }

    func presentedItemDidMove(to newURL: URL) { somethingChanged(newURL) }

    // Called before another process deletes the file: it is still there now, so the answer is "go ahead" and the app looks
    // again a moment later, when it has gone.
    func accommodatePresentedItemDeletion(completionHandler: @escaping (Error?) -> Void) {
        completionHandler(nil)
        somethingChanged(nil)
    }
}
