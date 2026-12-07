import AppKit
import ApplicationServices
import CoreMedia
import ImageIO
import QuartzCore
import ScreenCaptureKit
import UniformTypeIdentifiers

struct CameraError: Error {
  let message: String
  init(_ message: String) { self.message = message }
}

let outputLock = NSLock()

func send(_ object: [String: Any]) {
  guard let data = try? JSONSerialization.data(withJSONObject: object) else { return }
  outputLock.lock()
  FileHandle.standardOutput.write(data)
  FileHandle.standardOutput.write(Data([0x0A]))
  outputLock.unlock()
}

func note(_ text: String) {
  FileHandle.standardError.write(Data("dolly mac camera: \(text)\n".utf8))
}

func rounded(_ value: CGFloat) -> Double { (Double(value) * 100).rounded() / 100 }

func rectObject(_ rect: CGRect) -> [String: Any] {
  ["x": rounded(rect.minX), "y": rounded(rect.minY), "width": rounded(rect.width), "height": rounded(rect.height)]
}

func number(_ request: [String: Any], _ key: String) -> Double? {
  (request[key] as? NSNumber)?.doubleValue
}

func pointOf(_ request: [String: Any], _ key: String) throws -> CGPoint {
  guard let object = request[key] as? [String: Any], let x = number(object, "x"), let y = number(object, "y") else {
    throw CameraError("The request names no point \(key).")
  }
  return CGPoint(x: x, y: y)
}

func pause(_ milliseconds: Double) async {
  try? await Task.sleep(nanoseconds: UInt64(max(0, milliseconds) * 1_000_000))
}

func ease(_ t: Double) -> Double {
  t < 0.5 ? 4 * t * t * t : 1 - pow(-2 * t + 2, 3) / 2
}

let primaryHeight: CGFloat = NSScreen.screens.first?.frame.height ?? 0

func cgRect(fromCocoa rect: NSRect) -> CGRect {
  CGRect(x: rect.minX, y: primaryHeight - rect.maxY, width: rect.width, height: rect.height)
}

let sRGB = CGColorSpace(name: CGColorSpace.sRGB)!

struct CornerMask {
  let size: Int
  let corners: [[UInt8]]

  init?(_ bytes: UnsafePointer<UInt8>, width: Int, height: Int, rowBytes: Int) {
    let limit = min(width, height) / 2
    guard bytes[3] < 128,
      let down = (0..<limit).first(where: { bytes[$0 * rowBytes + 3] == 255 }),
      let across = (0..<limit).first(where: { bytes[$0 * 4 + 3] == 255 })
    else { return nil }
    let size = min(limit, max(down, across) + 2)
    self.size = size
    corners = CornerMask.origins(width: width, height: height, size: size).map { origin in
      (0..<size * size).map { index in bytes[(origin.y + index / size) * rowBytes + (origin.x + index % size) * 4 + 3] }
    }
  }

  static func origins(width: Int, height: Int, size: Int) -> [(x: Int, y: Int)] {
    [(0, 0), (width - size, 0), (0, height - size), (width - size, height - size)]
  }

  func flatten(_ bytes: UnsafeMutablePointer<UInt8>, width: Int, height: Int, rowBytes: Int) {
    guard size < min(width, height) / 2 else { return }
    for (corner, origin) in CornerMask.origins(width: width, height: height, size: size).enumerated() {
      let alphas = corners[corner]
      let inward = corner % 2 == 0 ? Array(0..<size) : Array((0..<size).reversed())
      for y in 0..<size {
        let row = bytes + (origin.y + y) * rowBytes + origin.x * 4
        guard let solid = inward.first(where: { alphas[y * size + $0] == 255 }) else { continue }
        let ref = row + solid * 4
        for x in inward.prefix(while: { $0 != solid }) {
          let pixel = row + x * 4
          let rest = 255 - Int(alphas[y * size + x])
          for channel in 0..<3 {
            pixel[channel] = UInt8(min(255, Int(pixel[channel]) + (Int(ref[channel]) * rest + 127) / 255))
          }
          pixel[3] = 255
        }
      }
    }
  }
}

func cornerRadius(_ bytes: UnsafePointer<UInt8>, width: Int, height: Int, rowBytes: Int) -> Int? {
  guard let diagonal = (0..<min(width, height) / 2).first(where: { bytes[$0 * rowBytes + $0 * 4 + 3] >= 128 }) else { return nil }
  return Int((Double(diagonal) / (1 - 1 / 2.0.squareRoot())).rounded())
}

func imageFrom(_ data: Data, width: Int, height: Int, rowBytes: Int) -> CGImage? {
  guard let provider = CGDataProvider(data: data as CFData) else { return nil }
  return CGImage(
    width: width, height: height, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: rowBytes, space: sRGB,
    bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.noneSkipFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue),
    provider: provider, decode: nil, shouldInterpolate: false, intent: .defaultIntent)
}

func write(_ image: CGImage, to url: URL, type: UTType, quality: Double?) throws {
  guard let destination = CGImageDestinationCreateWithURL(url as CFURL, type.identifier as CFString, 1, nil) else {
    throw CameraError("Could not write \(url.path).")
  }
  let options: [CFString: Any] = quality.map { [kCGImageDestinationLossyCompressionQuality: $0] } ?? [:]
  CGImageDestinationAddImage(destination, image, options as CFDictionary)
  guard CGImageDestinationFinalize(destination) else { throw CameraError("Could not write \(url.path).") }
}

final class ArrowView: NSView {
  static let pad: CGFloat = 6
  static let scaleX: CGFloat = 12 / 12.6
  static let scaleY: CGFloat = 18 / 19
  var pressed = false { didSet { needsDisplay = true } }
  override var isFlipped: Bool { true }

  override func draw(_ dirtyRect: NSRect) {
    guard let context = NSGraphicsContext.current?.cgContext else { return }
    context.clear(bounds)
    context.saveGState()
    context.translateBy(x: ArrowView.pad, y: ArrowView.pad)
    context.scaleBy(x: ArrowView.scaleX, y: ArrowView.scaleY)
    if pressed {
      context.translateBy(x: 0.6, y: 0.6)
      context.scaleBy(x: 0.86, y: 0.86)
      context.translateBy(x: -0.6, y: -0.6)
    }
    context.setShadow(offset: CGSize(width: 0, height: -1), blur: 2.4, color: NSColor(white: 0, alpha: 0.45).cgColor)
    let path = CGMutablePath()
    path.move(to: CGPoint(x: 0.6, y: 0.6))
    path.addLine(to: CGPoint(x: 0.6, y: 15.7))
    path.addLine(to: CGPoint(x: 4.3, y: 12.3))
    path.addLine(to: CGPoint(x: 6.7, y: 17.9))
    path.addQuadCurve(to: CGPoint(x: 7.7, y: 18.3), control: CGPoint(x: 7, y: 18.6))
    path.addLine(to: CGPoint(x: 9.4, y: 17.5))
    path.addQuadCurve(to: CGPoint(x: 9.8, y: 16.5), control: CGPoint(x: 10.1, y: 17.2))
    path.addLine(to: CGPoint(x: 7.4, y: 11.2))
    path.addLine(to: CGPoint(x: 12.2, y: 11.2))
    path.closeSubpath()
    context.addPath(path)
    context.setFillColor(NSColor.black.cgColor)
    context.setStrokeColor(NSColor.white.cgColor)
    context.setLineWidth(1.05)
    context.setLineJoin(.round)
    context.drawPath(using: .fillStroke)
    context.restoreGState()
  }
}

@MainActor
final class Cursor {
  let window: NSWindow
  let view: ArrowView
  var at = CGPoint.zero
  var shown = false

  init() {
    let size = NSSize(width: 12 + ArrowView.pad * 2, height: 18 + ArrowView.pad * 2)
    window = NSWindow(contentRect: NSRect(origin: .zero, size: size), styleMask: .borderless, backing: .buffered, defer: false)
    window.isOpaque = false
    window.backgroundColor = .clear
    window.hasShadow = false
    window.ignoresMouseEvents = true
    window.level = .screenSaver
    window.isReleasedWhenClosed = false
    window.collectionBehavior = [.canJoinAllSpaces, .stationary, .ignoresCycle, .fullScreenAuxiliary]
    view = ArrowView(frame: NSRect(origin: .zero, size: size))
    window.contentView = view
  }

  func place(_ point: CGPoint) {
    at = point
    let hotX = ArrowView.pad + 0.6 * ArrowView.scaleX
    let hotY = ArrowView.pad + 0.6 * ArrowView.scaleY
    window.setFrameOrigin(NSPoint(x: point.x - hotX, y: primaryHeight - point.y - (window.frame.height - hotY)))
  }

  func show(_ point: CGPoint) {
    place(point)
    view.pressed = false
    window.orderFrontRegardless()
    shown = true
  }

  func hide() {
    window.orderOut(nil)
    shown = false
  }

  func glide(to target: CGPoint, milliseconds: Double?) async {
    let from = at
    let dx = target.x - from.x
    let dy = target.y - from.y
    let distance = Double(hypot(dx, dy))
    let length = milliseconds ?? min(900, max(380, 300 + distance * 0.45))
    let bend = CGFloat(min(60, distance * 0.12))
    let normal = distance == 0 ? CGPoint.zero : CGPoint(x: -dy / CGFloat(distance), y: dx / CGFloat(distance))
    let control = CGPoint(x: from.x + dx * 0.5 + normal.x * bend, y: from.y + dy * 0.5 + normal.y * bend)
    let started = CACurrentMediaTime()
    while true {
      let t = min(1, (CACurrentMediaTime() - started) * 1000 / length)
      let e = CGFloat(ease(t))
      let x = (1 - e) * (1 - e) * from.x + 2 * (1 - e) * e * control.x + e * e * target.x
      let y = (1 - e) * (1 - e) * from.y + 2 * (1 - e) * e * control.y + e * e * target.y
      place(CGPoint(x: x, y: y))
      if t >= 1 { break }
      await pause(8)
    }
    place(target)
  }
}

final class Recorder: NSObject, SCStreamOutput, SCStreamDelegate {
  let folder: URL
  let mask: CornerMask?
  let queue = DispatchQueue(label: "dolly.frames")
  let encoders = DispatchQueue(label: "dolly.encode", attributes: .concurrent)
  let slots = DispatchSemaphore(value: 6)
  let group = DispatchGroup()
  let lock = NSLock()
  var stream: SCStream?
  var frames: [(at: Double, file: String)] = []
  var count = 0
  var failure: String?

  init(folder: URL, mask: CornerMask?) {
    self.folder = folder
    self.mask = mask
  }

  func stream(_ stream: SCStream, didOutputSampleBuffer sample: CMSampleBuffer, of type: SCStreamOutputType) {
    guard type == .screen, sample.isValid,
      let attachments = CMSampleBufferGetSampleAttachmentsArray(sample, createIfNecessary: false) as? [[SCStreamFrameInfo: Any]],
      let raw = attachments.first?[.status] as? Int, SCFrameStatus(rawValue: raw) == .complete,
      let buffer = sample.imageBuffer
    else { return }
    let presented = CMSampleBufferGetPresentationTimeStamp(sample).seconds
    let at = Date().timeIntervalSince1970 - (CACurrentMediaTime() - presented)
    CVPixelBufferLockBaseAddress(buffer, .readOnly)
    let width = CVPixelBufferGetWidth(buffer)
    let height = CVPixelBufferGetHeight(buffer)
    let rowBytes = CVPixelBufferGetBytesPerRow(buffer)
    guard let base = CVPixelBufferGetBaseAddress(buffer) else {
      CVPixelBufferUnlockBaseAddress(buffer, .readOnly)
      return
    }
    var data = Data(bytes: base, count: rowBytes * height)
    CVPixelBufferUnlockBaseAddress(buffer, .readOnly)
    let index = count
    count += 1
    let name = String(format: "%06d.jpg", index)
    let url = folder.appendingPathComponent(name)
    let mask = self.mask
    slots.wait()
    group.enter()
    encoders.async {
      defer {
        self.slots.signal()
        self.group.leave()
      }
      data.withUnsafeMutableBytes { pointer in
        guard let bytes = pointer.baseAddress?.assumingMemoryBound(to: UInt8.self) else { return }
        mask?.flatten(bytes, width: width, height: height, rowBytes: rowBytes)
      }
      guard let image = imageFrom(data, width: width, height: height, rowBytes: rowBytes) else { return }
      do {
        try write(image, to: url, type: .jpeg, quality: 0.92)
        self.lock.lock()
        self.frames.append((at, url.path))
        self.lock.unlock()
      } catch {
        self.lock.lock()
        self.failure = "A frame could not be written: \(error)"
        self.lock.unlock()
      }
    }
  }

  func stream(_ stream: SCStream, didStopWithError error: Error) {
    lock.lock()
    failure = "The screen capture stopped: \(error.localizedDescription)"
    lock.unlock()
  }

  var written: Int {
    lock.lock()
    defer { lock.unlock() }
    return frames.count
  }
}

let ROLE_ALIASES = ["text": "statictext", "toggle": "checkbox", "textbox": "textfield", "field": "textfield"]

func plain(_ text: String) -> String {
  text.lowercased().filter { $0.isLetter || $0.isNumber }
}

struct Query {
  let role: String?
  let name: String?
  let identifier: String?
  let value: String?
  let exact: Bool
  let index: Int

  init(_ request: [String: Any]) throws {
    guard let object = request["query"] as? [String: Any] else { throw CameraError("The request names no element.") }
    role = (object["role"] as? String).map { ROLE_ALIASES[plain($0)] ?? plain($0) }
    name = object["name"] as? String
    identifier = object["identifier"] as? String
    value = object["value"] as? String
    exact = (object["exact"] as? Bool) ?? true
    index = (object["index"] as? NSNumber)?.intValue ?? 0
  }

  var described: String {
    [role.map { "role \($0)" }, name.map { "name \"\($0)\"" }, identifier.map { "identifier \($0)" }, value.map { "value \"\($0)\"" }]
      .compactMap { $0 }.joined(separator: ", ")
  }

  func same(_ text: String?, _ wanted: String) -> Bool {
    guard let text, !text.isEmpty else { return false }
    return exact ? text == wanted : text.localizedCaseInsensitiveContains(wanted)
  }
}

let FIELDS = [
  kAXRoleAttribute, kAXSubroleAttribute, kAXTitleAttribute, kAXDescriptionAttribute, kAXIdentifierAttribute, kAXValueAttribute,
  "AXPlaceholderValue", kAXChildrenAttribute, kAXPositionAttribute, kAXSizeAttribute,
] as [String]

struct Node {
  let element: AXUIElement
  let values: [String: Any]

  init(_ element: AXUIElement) {
    self.element = element
    var raw: CFArray?
    var values: [String: Any] = [:]
    if AXUIElementCopyMultipleAttributeValues(element, FIELDS as CFArray, AXCopyMultipleAttributeOptions(rawValue: 0), &raw) == .success,
      let array = raw as? [Any]
    {
      for (index, key) in FIELDS.enumerated() where index < array.count {
        let value = array[index]
        if CFGetTypeID(value as CFTypeRef) == AXValueGetTypeID(), AXValueGetType(value as! AXValue) == .axError { continue }
        values[key] = value
      }
    }
    self.values = values
  }

  func string(_ key: String) -> String? { values[key] as? String }

  var children: [AXUIElement] { values[kAXChildrenAttribute] as? [AXUIElement] ?? [] }

  var frame: CGRect? {
    guard let position = values[kAXPositionAttribute], let size = values[kAXSizeAttribute] else { return nil }
    var point = CGPoint.zero
    var extent = CGSize.zero
    AXValueGetValue(position as! AXValue, .cgPoint, &point)
    AXValueGetValue(size as! AXValue, .cgSize, &extent)
    return CGRect(origin: point, size: extent)
  }

  func matches(_ query: Query) -> Bool {
    if let role = query.role {
      let mine = plain(string(kAXRoleAttribute).map { $0.hasPrefix("AX") ? String($0.dropFirst(2)) : $0 } ?? "")
      let sub = plain(string(kAXSubroleAttribute).map { $0.hasPrefix("AX") ? String($0.dropFirst(2)) : $0 } ?? "")
      if mine != role && sub != role { return false }
    }
    if let identifier = query.identifier, string(kAXIdentifierAttribute) != identifier { return false }
    if let name = query.name {
      let named = [string(kAXTitleAttribute), string(kAXDescriptionAttribute), string("AXPlaceholderValue"), string(kAXValueAttribute)]
      if !named.contains(where: { query.same($0, name) }) { return false }
    }
    if let value = query.value, !query.same(string(kAXValueAttribute), value) { return false }
    return true
  }
}

func attribute(_ element: AXUIElement, _ name: String) -> CFTypeRef? {
  var value: CFTypeRef?
  return AXUIElementCopyAttributeValue(element, name as CFString, &value) == .success ? value : nil
}

func setAttribute(_ element: AXUIElement, _ name: String, _ value: CFTypeRef) -> AXError {
  AXUIElementSetAttributeValue(element, name as CFString, value)
}

func frameOf(_ element: AXUIElement) -> CGRect? {
  guard let position = attribute(element, kAXPositionAttribute), let size = attribute(element, kAXSizeAttribute) else { return nil }
  var point = CGPoint.zero
  var extent = CGSize.zero
  AXValueGetValue(position as! AXValue, .cgPoint, &point)
  AXValueGetValue(size as! AXValue, .cgSize, &extent)
  return CGRect(origin: point, size: extent)
}

func boundsFor(_ element: AXUIElement, location: Int, length: Int) -> CGRect? {
  var range = CFRange(location: location, length: length)
  guard let parameter = AXValueCreate(.cfRange, &range) else { return nil }
  var value: CFTypeRef?
  guard
    AXUIElementCopyParameterizedAttributeValue(element, kAXBoundsForRangeParameterizedAttribute as CFString, parameter, &value) == .success,
    let value
  else { return nil }
  var rect = CGRect.zero
  AXValueGetValue(value as! AXValue, .cgRect, &rect)
  return rect
}

let KEYS: [String: CGKeyCode] = [
  "a": 0, "s": 1, "d": 2, "f": 3, "h": 4, "g": 5, "z": 6, "x": 7, "c": 8, "v": 9, "b": 11, "q": 12, "w": 13, "e": 14, "r": 15,
  "y": 16, "t": 17, "1": 18, "2": 19, "3": 20, "4": 21, "6": 22, "5": 23, "=": 24, "9": 25, "7": 26, "-": 27, "8": 28, "0": 29,
  "]": 30, "o": 31, "u": 32, "[": 33, "i": 34, "p": 35, "l": 37, "j": 38, "'": 39, "k": 40, ";": 41, "\\": 42, ",": 43, "/": 44,
  "n": 45, "m": 46, ".": 47, "`": 50, "enter": 36, "return": 36, "tab": 48, "space": 49, "backspace": 51, "delete": 117,
  "escape": 53, "arrowleft": 123, "arrowright": 124, "arrowdown": 125, "arrowup": 126, "home": 115, "end": 119,
  "pageup": 116, "pagedown": 121,
]

let MODIFIERS: [String: CGEventFlags] = [
  "cmd": .maskCommand, "command": .maskCommand, "meta": .maskCommand, "shift": .maskShift, "alt": .maskAlternate,
  "option": .maskAlternate, "ctrl": .maskControl, "control": .maskControl,
]

@MainActor
final class Camera {
  var pid: pid_t = 0
  var running: NSRunningApplication?
  var app: AXUIElement?
  var window: AXUIElement?
  var frame = CGRect.zero
  var launched = false
  var mask: CornerMask?
  var screen = false
  let cursor = Cursor()
  let source = CGEventSource(stateID: .hidSystemState)
  var recorder: Recorder?
  var tail: Task<Void, Never> = Task {}

  func enqueue(_ request: [String: Any]) {
    let previous = tail
    tail = Task { @MainActor in
      await previous.value
      let id = request["id"] ?? NSNull()
      do {
        var result = try await self.handle(request)
        result["id"] = id
        result["ok"] = true
        send(result)
      } catch let failure as CameraError {
        send(["id": id, "ok": false, "error": failure.message])
      } catch {
        send(["id": id, "ok": false, "error": error.localizedDescription])
      }
    }
  }

  func handle(_ request: [String: Any]) async throws -> [String: Any] {
    switch request["op"] as? String ?? "" {
    case "launch": return try await launch(request)
    case "screen": return try await openScreen()
    case "front":
      if !screen { try await front() }
      return [:]
    case "window": return ["window": rectObject(CGRect(origin: .zero, size: frame.size))]
    case "find": return ["rect": rectObject(try await rect(of: try Query(request), timeout: number(request, "timeout") ?? 10000))]
    case "text": return try await text(request)
    case "press": return try await press(request)
    case "focus": return try await focus(request)
    case "rest":
      cursor.hide()
      if !screen { move(global(CGPoint(x: frame.width / 2, y: 4))) }
      return [:]
    case "still": return try await still(request)
    case "cursor.show":
      cursor.show(global(try pointOf(request, "at")))
      return [:]
    case "cursor.hide":
      cursor.hide()
      return [:]
    case "cursor.glide":
      let target = global(try pointOf(request, "to"))
      await cursor.glide(to: target, milliseconds: number(request, "milliseconds"))
      move(target)
      return [:]
    case "click": return try await click(request)
    case "drag": return try await drag(request)
    case "type": return try await type(request)
    case "key": return try await key(request)
    case "clip.start": return try await startClip(request)
    case "clip.stop": return try await stopClip()
    case "quit": return await quit(request)
    case let op: throw CameraError("The Mac camera has no operation \(op).")
    }
  }

  func global(_ point: CGPoint) -> CGPoint {
    CGPoint(x: frame.minX + point.x, y: frame.minY + point.y)
  }

  func local(_ rect: CGRect) -> CGRect {
    rect.offsetBy(dx: -frame.minX, dy: -frame.minY)
  }

  func resolve(_ target: String) throws -> URL {
    if target.hasSuffix(".app") || target.contains("/") {
      let url = URL(fileURLWithPath: target)
      guard FileManager.default.fileExists(atPath: url.path) else { throw CameraError("There is no app at \(target).") }
      return url
    }
    guard let url = NSWorkspace.shared.urlForApplication(withBundleIdentifier: target) else {
      throw CameraError("No app on this Mac has the bundle id \(target).")
    }
    return url
  }

  func launch(_ request: [String: Any]) async throws -> [String: Any] {
    guard AXIsProcessTrusted() else {
      throw CameraError(
        "Accessibility is off for the app this shoot runs in (your terminal or editor): turn it on in System Settings → Privacy & Security → Accessibility, then shoot again.")
    }
    guard CGPreflightScreenCaptureAccess() else {
      CGRequestScreenCaptureAccess()
      throw CameraError(
        "Screen Recording is off for the app this shoot runs in (your terminal or editor): turn it on in System Settings → Privacy & Security → Screen & System Audio Recording, then shoot again.")
    }
    guard let target = request["app"] as? String else { throw CameraError("The request names no app.") }
    let url = try resolve(target)
    let identifier = Bundle(url: url)?.bundleIdentifier
    let open = NSWorkspace.shared.runningApplications.first {
      $0.bundleURL?.standardizedFileURL == url.standardizedFileURL
        || (identifier != nil && $0.bundleIdentifier == identifier)
    }
    if let open {
      running = open
      launched = false
    } else {
      let configuration = NSWorkspace.OpenConfiguration()
      configuration.arguments = request["args"] as? [String] ?? []
      configuration.activates = true
      configuration.addsToRecentItems = false
      configuration.promptsUserIfNeeded = false
      running = try await NSWorkspace.shared.openApplication(at: url, configuration: configuration)
      launched = true
    }
    guard let running else { throw CameraError("\(target) did not open.") }
    pid = running.processIdentifier
    let element = AXUIElementCreateApplication(pid)
    AXUIElementSetMessagingTimeout(element, 3)
    app = element
    window = try await waitForWindow(timeout: 30)
    try place(width: number(request, "width"), height: number(request, "height"))
    try await front()
    await pause(500)
    guard let window, let placed = frameOf(window) else { throw CameraError("The window has no frame.") }
    frame = placed
    let (filter, configuration) = try await capture(cursor: false, alone: true)
    let image = try await SCScreenshotManager.captureImage(contentFilter: filter, configuration: configuration)
    let scale = Double(filter.pointPixelScale)
    let shape = measured(image)
    mask = shape?.mask
    return [
      "pid": Int(pid),
      "launched": launched,
      "name": running.localizedName ?? url.deletingPathExtension().lastPathComponent,
      "window": ["width": rounded(frame.width), "height": rounded(frame.height)],
      "scale": scale,
      "corner": shape?.radius.map { rounded(CGFloat($0) / CGFloat(scale)) } ?? NSNull(),
    ]
  }

  func measured(_ image: CGImage) -> (mask: CornerMask?, radius: Int?)? {
    let width = image.width
    let height = image.height
    let rowBytes = width * 4
    var data = Data(count: rowBytes * height)
    return data.withUnsafeMutableBytes { pointer -> (mask: CornerMask?, radius: Int?)? in
      guard let base = pointer.baseAddress,
        let context = CGContext(
          data: base, width: width, height: height, bitsPerComponent: 8, bytesPerRow: rowBytes, space: sRGB,
          bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)
      else { return nil }
      context.clear(CGRect(x: 0, y: 0, width: width, height: height))
      context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
      let bytes = UnsafePointer(base.assumingMemoryBound(to: UInt8.self))
      return (
        CornerMask(bytes, width: width, height: height, rowBytes: rowBytes),
        cornerRadius(bytes, width: width, height: height, rowBytes: rowBytes)
      )
    }
  }

  func waitForWindow(timeout: Double) async throws -> AXUIElement {
    guard let app else { throw CameraError("No app is open.") }
    let started = CACurrentMediaTime()
    while (CACurrentMediaTime() - started) * 1000 < timeout * 1000 {
      if let main = attribute(app, kAXMainWindowAttribute), CFGetTypeID(main) == AXUIElementGetTypeID() {
        return main as! AXUIElement
      }
      let windows = attribute(app, kAXWindowsAttribute) as? [AXUIElement] ?? []
      if let standard = windows.first(where: { (attribute($0, kAXSubroleAttribute) as? String) == kAXStandardWindowSubrole }) {
        return standard
      }
      await pause(200)
    }
    throw CameraError("The app opened no window within \(Int(timeout)) seconds.")
  }

  func place(width: Double?, height: Double?) throws {
    guard let window else { return }
    let screen = NSScreen.screens.first { $0.frame.contains(NSPoint(x: NSScreen.screens[0].frame.midX, y: 1)) } ?? NSScreen.screens[0]
    let visible = cgRect(fromCocoa: screen.visibleFrame)
    let current = frameOf(window)?.size ?? CGSize(width: 1280, height: 800)
    var size = CGSize(width: width ?? current.width, height: height ?? current.height)
    guard size.width <= visible.width, size.height <= visible.height else {
      throw CameraError(
        "A \(Int(size.width))×\(Int(size.height)) window does not fit this screen, whose free area is \(Int(visible.width))×\(Int(visible.height)): ask for a smaller window.")
    }
    var origin = CGPoint(x: visible.minX + ((visible.width - size.width) / 2).rounded(), y: visible.minY + ((visible.height - size.height) / 2).rounded())
    _ = setAttribute(window, kAXPositionAttribute, AXValueCreate(.cgPoint, &origin)!)
    _ = setAttribute(window, kAXSizeAttribute, AXValueCreate(.cgSize, &size)!)
    _ = setAttribute(window, kAXPositionAttribute, AXValueCreate(.cgPoint, &origin)!)
    if let placed = frameOf(window) {
      frame = placed
      if abs(placed.width - size.width) > 0.5 || abs(placed.height - size.height) > 0.5 {
        note("the window took \(Int(placed.width))×\(Int(placed.height)) rather than \(Int(size.width))×\(Int(size.height))")
      }
    }
  }

  func front() async throws {
    guard let app, let window else { throw CameraError("No app is open.") }
    running?.activate(options: [.activateAllWindows])
    _ = setAttribute(app, kAXFrontmostAttribute, kCFBooleanTrue)
    _ = setAttribute(window, kAXMainAttribute, kCFBooleanTrue)
    AXUIElementPerformAction(window, kAXRaiseAction as CFString)
    for _ in 0..<30 {
      if NSWorkspace.shared.frontmostApplication?.processIdentifier == pid { break }
      await pause(100)
    }
    if let placed = frameOf(window) { frame = placed }
  }

  func inFront() async throws {
    if screen || NSWorkspace.shared.frontmostApplication?.processIdentifier == pid { return }
    try await front()
    guard NSWorkspace.shared.frontmostApplication?.processIdentifier == pid else {
      let other = NSWorkspace.shared.frontmostApplication?.localizedName ?? "another app"
      throw CameraError(
        "\(running?.localizedName ?? "The app") is no longer in front (\(other) is), so the take stopped before Dolly's clicks or keys could reach another app.")
    }
  }

  func roots() -> [AXUIElement] {
    guard let app else { return [] }
    var found: [AXUIElement] = []
    if let window { found.append(window) }
    for other in attribute(app, kAXWindowsAttribute) as? [AXUIElement] ?? [] where !found.contains(where: { CFEqual($0, other) }) {
      found.append(other)
    }
    return found
  }

  func search(_ query: Query) -> (AXUIElement, CGRect)? {
    var matched = 0
    var visited = 0
    for root in roots() {
      var stack = [root]
      while let element = stack.popLast(), visited < 20000 {
        visited += 1
        let node = Node(element)
        if node.matches(query), let rect = node.frame, rect.width > 0, rect.height > 0 {
          if matched == query.index { return (element, rect) }
          matched += 1
        }
        stack.append(contentsOf: node.children.reversed())
      }
    }
    return nil
  }

  func element(_ query: Query, timeout: Double) async throws -> (AXUIElement, CGRect) {
    let started = CACurrentMediaTime()
    while true {
      if let found = search(query) { return found }
      if (CACurrentMediaTime() - started) * 1000 >= timeout {
        throw CameraError("No element with \(query.described) showed in \(running?.localizedName ?? "the app") within \(Int(timeout / 1000)) seconds.")
      }
      await pause(150)
    }
  }

  func rect(of query: Query, timeout: Double) async throws -> CGRect {
    local(try await element(query, timeout: timeout).1)
  }

  func text(_ request: [String: Any]) async throws -> [String: Any] {
    let (field, area) = try await element(try Query(request), timeout: number(request, "timeout") ?? 10000)
    let value = attribute(field, kAXValueAttribute) as? String ?? ""
    let length = (attribute(field, kAXNumberOfCharactersAttribute) as? NSNumber)?.intValue ?? value.utf16.count
    var selection = CFRange(location: length, length: 0)
    if let selected = attribute(field, kAXSelectedTextRangeAttribute) {
      AXValueGetValue(selected as! AXValue, .cfRange, &selection)
    }
    let lineHeight: CGFloat = {
      if length > 0, let box = boundsFor(field, location: 0, length: 1), box.height > 0 { return box.height }
      return 17
    }()
    func edge(_ offset: Int) -> CGRect? {
      if offset < length, let box = boundsFor(field, location: offset, length: 1), box.height > 0 {
        return CGRect(x: box.minX, y: box.minY, width: 0, height: box.height)
      }
      if offset > 0, let box = boundsFor(field, location: offset - 1, length: 1), box.height > 0 {
        return CGRect(x: box.maxX, y: box.minY, width: 0, height: box.height)
      }
      if let box = boundsFor(field, location: offset, length: 0), box.height > 0 { return box }
      return nil
    }
    let measured = edge(selection.location) ?? CGRect(x: area.minX, y: area.midY - lineHeight / 2, width: 0, height: lineHeight)
    let at = CGRect(
      x: min(max(measured.minX, area.minX), area.maxX),
      y: (area.minY...area.maxY).contains(measured.midY) ? measured.minY : area.midY - measured.height / 2,
      width: 0, height: measured.height)
    var result: [String: Any] = [
      "field": rectObject(local(area)),
      "caret": rectObject(local(CGRect(x: at.minX, y: at.minY, width: 1.5, height: at.height))),
      "length": length,
    ]
    if (request["chars"] as? Bool) == true {
      let chars = (0...length).map { offset -> Double in rounded((edge(offset)?.minX ?? at.minX) - frame.minX) }
      result["chars"] = chars
      if length > 0, let first = edge(0), let last = edge(length) {
        result["text"] = rectObject(local(CGRect(x: first.minX, y: first.minY, width: last.minX - first.minX, height: first.height)))
      }
    }
    return result
  }

  func press(_ request: [String: Any]) async throws -> [String: Any] {
    let (found, _) = try await element(try Query(request), timeout: number(request, "timeout") ?? 10000)
    let result = AXUIElementPerformAction(found, kAXPressAction as CFString)
    guard result == .success else { throw CameraError("The element would not press (\(result.rawValue)).") }
    return [:]
  }

  func focus(_ request: [String: Any]) async throws -> [String: Any] {
    try await inFront()
    let (found, _) = try await element(try Query(request), timeout: number(request, "timeout") ?? 10000)
    _ = setAttribute(found, kAXFocusedAttribute, kCFBooleanTrue)
    return [:]
  }

  func openScreen() async throws -> [String: Any] {
    guard CGPreflightScreenCaptureAccess() else {
      CGRequestScreenCaptureAccess()
      throw CameraError(
        "Screen Recording is off for the app this shoot runs in (your terminal or editor): turn it on in System Settings → Privacy & Security → Screen & System Audio Recording, then shoot again.")
    }
    screen = true
    pid = 0
    mask = nil
    frame = CGDisplayBounds(CGMainDisplayID())
    let (filter, _) = try await capture(cursor: false, person: true)
    return [
      "name": "Screen",
      "window": ["width": rounded(frame.width), "height": rounded(frame.height)],
      "scale": Double(filter.pointPixelScale),
      "corner": NSNull(),
    ]
  }

  func capture(cursor withCursor: Bool, alone: Bool = false, person: Bool = false) async throws -> (SCContentFilter, SCStreamConfiguration) {
    let content = try await SCShareableContent.excludingDesktopWindows(true, onScreenWindowsOnly: true)
    let centre = CGPoint(x: frame.midX, y: frame.midY)
    guard let display = content.displays.first(where: { $0.frame.contains(centre) }) ?? content.displays.first else {
      throw CameraError("No display shows the window.")
    }
    let own = getpid()
    guard screen || content.applications.contains(where: { $0.processID == pid }) else {
      throw CameraError("The app has no window on screen to film.")
    }
    let others = content.applications.filter {
      screen ? $0.processID == own : $0.processID != pid && !(withCursor && $0.processID == own)
    }
    let filter =
      alone
      ? SCContentFilter(display: display, including: content.applications.filter { $0.processID == pid }, exceptingWindows: [])
      : SCContentFilter(display: display, excludingApplications: others, exceptingWindows: [])
    let scale = CGFloat(filter.pointPixelScale)
    let configuration = SCStreamConfiguration()
    configuration.sourceRect = CGRect(
      x: frame.minX - display.frame.minX, y: frame.minY - display.frame.minY, width: frame.width, height: frame.height)
    configuration.width = Int((frame.width * scale).rounded())
    configuration.height = Int((frame.height * scale).rounded())
    configuration.scalesToFit = false
    configuration.showsCursor = person
    configuration.pixelFormat = kCVPixelFormatType_32BGRA
    configuration.colorSpaceName = CGColorSpace.sRGB
    configuration.backgroundColor = CGColor.clear
    configuration.ignoreShadowsDisplay = true
    configuration.capturesAudio = false
    configuration.minimumFrameInterval = CMTime(value: 1, timescale: 60)
    configuration.queueDepth = 8
    return (filter, configuration)
  }

  func still(_ request: [String: Any]) async throws -> [String: Any] {
    guard let path = request["file"] as? String else { throw CameraError("The request names no file.") }
    try await inFront()
    let (filter, configuration) = try await capture(cursor: false)
    let image = try await SCScreenshotManager.captureImage(contentFilter: filter, configuration: configuration)
    let width = image.width
    let height = image.height
    let rowBytes = width * 4
    var data = Data(count: rowBytes * height)
    let flat: CGImage? = data.withUnsafeMutableBytes { pointer in
      guard let base = pointer.baseAddress,
        let context = CGContext(
          data: base, width: width, height: height, bitsPerComponent: 8, bytesPerRow: rowBytes, space: sRGB,
          bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)
      else { return nil }
      context.clear(CGRect(x: 0, y: 0, width: width, height: height))
      context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
      mask?.flatten(base.assumingMemoryBound(to: UInt8.self), width: width, height: height, rowBytes: rowBytes)
      return context.makeImage()
    }
    guard let flat, let opaque = flat.copy(colorSpace: sRGB) else { throw CameraError("The still could not be drawn.") }
    try write(opaque, to: URL(fileURLWithPath: path), type: .png, quality: nil)
    return ["width": width, "height": height]
  }

  func move(_ point: CGPoint) {
    CGEvent(mouseEventSource: source, mouseType: .mouseMoved, mouseCursorPosition: point, mouseButton: .left)?.post(tap: .cghidEventTap)
  }

  func button(_ type: CGEventType, _ point: CGPoint) {
    let event = CGEvent(mouseEventSource: source, mouseType: type, mouseCursorPosition: point, mouseButton: .left)
    event?.setIntegerValueField(.mouseEventClickState, value: 1)
    event?.post(tap: .cghidEventTap)
  }

  func click(_ request: [String: Any]) async throws -> [String: Any] {
    let point = global(try pointOf(request, "at"))
    try await inFront()
    move(point)
    await pause(30)
    cursor.view.pressed = true
    button(.leftMouseDown, point)
    await pause(90)
    button(.leftMouseUp, point)
    cursor.view.pressed = false
    return [:]
  }

  func drag(_ request: [String: Any]) async throws -> [String: Any] {
    let from = global(try pointOf(request, "from"))
    let to = global(try pointOf(request, "to"))
    let milliseconds = number(request, "milliseconds") ?? 900
    try await inFront()
    await cursor.glide(to: from, milliseconds: nil)
    move(from)
    await pause(30)
    cursor.view.pressed = true
    button(.leftMouseDown, from)
    let steps = max(2, Int((milliseconds / 16).rounded()))
    for step in 1...steps {
      let progress = CGFloat(ease(Double(step) / Double(steps)))
      let point = CGPoint(x: (from.x + (to.x - from.x) * progress).rounded(), y: (from.y + (to.y - from.y) * progress).rounded())
      cursor.place(point)
      button(.leftMouseDragged, point)
      await pause(16)
    }
    button(.leftMouseUp, to)
    cursor.view.pressed = false
    return [:]
  }

  func keystroke(_ code: CGKeyCode, flags: CGEventFlags = [], text: String? = nil) {
    for down in [true, false] {
      guard let event = CGEvent(keyboardEventSource: source, virtualKey: code, keyDown: down) else { continue }
      event.flags = flags
      if let text {
        let units = Array(text.utf16)
        event.keyboardSetUnicodeString(stringLength: units.count, unicodeString: units)
      }
      event.post(tap: .cghidEventTap)
    }
  }

  func type(_ request: [String: Any]) async throws -> [String: Any] {
    guard let text = request["text"] as? String else { throw CameraError("The request names no text.") }
    let delay = number(request, "delay") ?? 55
    for character in text {
      try await inFront()
      switch character {
      case "\n": keystroke(36)
      case "\t": keystroke(48)
      default: keystroke(0, text: String(character))
      }
      await pause(delay)
    }
    return [:]
  }

  func key(_ request: [String: Any]) async throws -> [String: Any] {
    guard let keys = request["keys"] as? String else { throw CameraError("The request names no keys.") }
    let parts = keys.split(separator: "+").map { $0.trimmingCharacters(in: .whitespaces).lowercased() }
    var flags: CGEventFlags = []
    for part in parts.dropLast() {
      guard let flag = MODIFIERS[part] else { throw CameraError("\(part) is not a modifier key.") }
      flags.insert(flag)
    }
    guard let last = parts.last, let code = KEYS[last] else { throw CameraError("Dolly does not know the key \(keys).") }
    try await inFront()
    keystroke(code, flags: flags)
    return [:]
  }

  func startClip(_ request: [String: Any]) async throws -> [String: Any] {
    guard let folder = request["folder"] as? String else { throw CameraError("The request names no folder.") }
    let person = (request["person"] as? Bool) ?? false
    if !person { try await inFront() }
    let (filter, configuration) = try await capture(cursor: !person, person: person)
    let recorder = Recorder(folder: URL(fileURLWithPath: folder), mask: mask)
    let stream = SCStream(filter: filter, configuration: configuration, delegate: recorder)
    try stream.addStreamOutput(recorder, type: .screen, sampleHandlerQueue: recorder.queue)
    try await stream.startCapture()
    recorder.stream = stream
    self.recorder = recorder
    for _ in 0..<100 where recorder.written == 0 { await pause(50) }
    guard recorder.written > 0 else { throw CameraError("The screen capture sent no frame.") }
    return [:]
  }

  func stopClip() async throws -> [String: Any] {
    guard let recorder, let stream = recorder.stream else { throw CameraError("No clip is recording.") }
    try await stream.stopCapture()
    await withCheckedContinuation { (done: CheckedContinuation<Void, Never>) in
      recorder.group.notify(queue: .main) { done.resume() }
    }
    self.recorder = nil
    if let failure = recorder.failure { throw CameraError(failure) }
    let frames = recorder.frames.sorted { $0.at < $1.at }.map { ["at": $0.at, "file": $0.file] as [String: Any] }
    return ["frames": frames]
  }

  func quit(_ request: [String: Any]) async -> [String: Any] {
    cursor.hide()
    if let stream = recorder?.stream { try? await stream.stopCapture() }
    if launched, (request["app"] as? Bool) ?? true, let running {
      running.terminate()
      for _ in 0..<50 where !running.isTerminated { await pause(100) }
    }
    return [:]
  }
}

let application = NSApplication.shared
application.setActivationPolicy(.accessory)
let camera = MainActor.assumeIsolated { Camera() }

Thread.detachNewThread {
  while let line = readLine() {
    guard let data = line.data(using: .utf8),
      let request = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
    else {
      send(["ok": false, "error": "The Mac camera could not read a request."])
      continue
    }
    DispatchQueue.main.async { MainActor.assumeIsolated { camera.enqueue(request) } }
  }
  DispatchQueue.main.async { exit(0) }
}

application.run()
