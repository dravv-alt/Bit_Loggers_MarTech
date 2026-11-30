import AVFoundation
import Flutter
import Photos
import Speech
import UIKit
import UserNotifications

@main
@objc class AppDelegate: FlutterAppDelegate, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
  private var activePickerResult: FlutterResult?

  override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
  ) -> Bool {
    GeneratedPluginRegistrant.register(with: self)
    if let controller = window?.rootViewController as? FlutterViewController {
      let bridge = FlutterMethodChannel(
        name: "com.bitloggers.martech/hardware_bridge",
        binaryMessenger: controller.binaryMessenger
      )
      bridge.setMethodCallHandler { [weak self] call, result in
        self?.handleBridgeCall(call, result: result, host: controller)
      }
    }
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }

  private func handleBridgeCall(
    _ call: FlutterMethodCall,
    result: @escaping FlutterResult,
    host: FlutterViewController
  ) {
    let args = call.arguments as? [String: Any]
    let kind = args?["type"] as? String ?? ""

    switch call.method {
    case "checkPermission":
      queryGrantStatus(kind: kind, result: result)
    case "requestPermission":
      askGrantStatus(kind: kind, result: result)
    case "openAppSettings":
      if let url = URL(string: UIApplication.openSettingsURLString) {
        UIApplication.shared.open(url, options: [:]) { _ in result(nil) }
      } else {
        result(nil)
      }
    case "captureCameraCreative":
      openMediaPicker(source: .camera, host: host, result: result)
    case "pickGalleryImage":
      openMediaPicker(source: .photoLibrary, host: host, result: result)
    case "dictateVoiceBrief":
      result(nil)
    default:
      result(FlutterMethodNotImplemented)
    }
  }

  private func queryGrantStatus(kind: String, result: @escaping FlutterResult) {
    switch kind {
    case "camera":
      switch AVCaptureDevice.authorizationStatus(for: .video) {
      case .authorized: result("granted")
      case .notDetermined: result("not_determined")
      case .denied, .restricted: result("permanently_denied")
      @unknown default: result("unknown")
      }
    case "microphone":
      switch AVAudioSession.sharedInstance().recordPermission {
      case .granted: result("granted")
      case .undetermined: result("not_determined")
      case .denied: result("permanently_denied")
      @unknown default: result("unknown")
      }
    case "photos":
      let status: PHAuthorizationStatus
      if #available(iOS 14, *) {
        status = PHPhotoLibrary.authorizationStatus(for: .readWrite)
      } else {
        status = PHPhotoLibrary.authorizationStatus()
      }
      if #available(iOS 14, *), status == .limited {
        result("limited")
        return
      }
      switch status {
      case .authorized: result("granted")
      case .notDetermined: result("not_determined")
      case .denied, .restricted: result("permanently_denied")
      default: result("unknown")
      }
    case "notifications":
      UNUserNotificationCenter.current().getNotificationSettings { settings in
        DispatchQueue.main.async {
          switch settings.authorizationStatus {
          case .authorized, .provisional, .ephemeral: result("granted")
          case .notDetermined: result("not_determined")
          case .denied: result("permanently_denied")
          @unknown default: result("unknown")
          }
        }
      }
    default:
      result("unknown")
    }
  }

  private func askGrantStatus(kind: String, result: @escaping FlutterResult) {
    switch kind {
    case "camera":
      AVCaptureDevice.requestAccess(for: .video) { ok in
        DispatchQueue.main.async { result(ok ? "granted" : "permanently_denied") }
      }
    case "microphone":
      AVAudioSession.sharedInstance().requestRecordPermission { micOk in
        SFSpeechRecognizer.requestAuthorization { _ in
          DispatchQueue.main.async { result(micOk ? "granted" : "permanently_denied") }
        }
      }
    case "photos":
      let handler: (PHAuthorizationStatus) -> Void = { st in
        DispatchQueue.main.async {
          if #available(iOS 14, *), st == .limited {
            result("limited")
          } else {
            result(st == .authorized ? "granted" : "permanently_denied")
          }
        }
      }
      if #available(iOS 14, *) {
        PHPhotoLibrary.requestAuthorization(for: .readWrite, handler: handler)
      } else {
        PHPhotoLibrary.requestAuthorization(handler)
      }
    case "notifications":
      UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .badge, .sound]) { ok, _ in
        DispatchQueue.main.async { result(ok ? "granted" : "permanently_denied") }
      }
    default:
      result("unknown")
    }
  }

  private func openMediaPicker(
    source: UIImagePickerController.SourceType,
    host: FlutterViewController,
    result: @escaping FlutterResult
  ) {
    guard activePickerResult == nil, UIImagePickerController.isSourceTypeAvailable(source) else {
      result(nil)
      return
    }
    activePickerResult = result
    let picker = UIImagePickerController()
    picker.sourceType = source
    picker.delegate = self
    host.present(picker, animated: true)
  }

  func imagePickerControllerDidCancel(_ picker: UIImagePickerController) {
    picker.dismiss(animated: true)
    activePickerResult?(nil)
    activePickerResult = nil
  }

  func imagePickerController(
    _ picker: UIImagePickerController,
    didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]
  ) {
    picker.dismiss(animated: true)
    defer { activePickerResult = nil }
    guard let image = info[.originalImage] as? UIImage else {
      activePickerResult?(nil)
      return
    }
    let maxSide: CGFloat = 1280
    let scale = min(1.0, maxSide / max(image.size.width, image.size.height))
    let target = CGSize(width: image.size.width * scale, height: image.size.height * scale)
    let renderer = UIGraphicsImageRenderer(size: target)
    let resized = renderer.image { _ in image.draw(in: CGRect(origin: .zero, size: target)) }
    guard let jpeg = resized.jpegData(compressionQuality: 0.86) else {
      activePickerResult?(nil)
      return
    }
    let path = (NSTemporaryDirectory() as NSString).appendingPathComponent("cg_media_\(Int(Date().timeIntervalSince1970)).jpg")
    try? jpeg.write(to: URL(fileURLWithPath: path))
    activePickerResult?([
      "name": "Creative Asset",
      "path": path,
      "width": Int(target.width),
      "height": Int(target.height),
      "savedMemoryMb": 0.0
    ])
  }
}
