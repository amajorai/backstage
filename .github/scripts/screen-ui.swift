// Small UI driver for the tests of the installed app (macOS runner).
// Finds text on screen with Vision OCR and clicks or types like a user, so the
// test does not depend on the accessibility tree of the web view.
//   screen-ui find <text>       print "x y" of the text, exit 1 if absent
//   screen-ui findword <word>   the same for one word, also in a line with others
//   screen-ui click <text>      click the text (last match if it shows twice)
//   screen-ui clickword <word>  click one word, also when it stands in a line
//                               with others (two buttons side by side)
//   screen-ui rightclick <word> open the menu of that word
//   screen-ui hover <text>      move the pointer over the text
//   screen-ui clickxy <x> <y>   click a point
//   screen-ui move <x> <y>      move the pointer to a point
//   screen-ui drag <x1> <y1> <x2> <y2>  drag from one point to another
//   screen-ui type <string>     type a string
//   screen-ui key <name>        press a key or a shortcut, see keys below
//   screen-ui width             width of the screen in points
//   screen-ui text              print all text on screen, one line each
import AppKit
import CoreGraphics
import CoreML
import Foundation
import ImageIO
import Vision

struct Hit { let text: String; let x: Double; let y: Double }

// Set by the commands that look for one word: every word is a hit of its own
// then, not every line.
var byWord = false

// CGDisplayCreateImage is gone from the macOS 15 SDK, so the main display is
// captured with the system screencapture tool and read back from a temp file.
func captureScreen() -> CGImage? {
  let file = FileManager.default.temporaryDirectory
    .appendingPathComponent("screen-ui-\(getpid()).png")
  defer { try? FileManager.default.removeItem(at: file) }
  let task = Process()
  task.executableURL = URL(fileURLWithPath: "/usr/sbin/screencapture")
  task.arguments = ["-x", "-m", "-t", "png", file.path]
  guard (try? task.run()) != nil else { return nil }
  task.waitUntilExit()
  // Read the bytes now: the image decodes lazily, and the deferred removal of
  // the file used to leave Vision (and Tesseract) a blank screen to read.
  guard task.terminationStatus == 0,
    let bytes = try? Data(contentsOf: file),
    let source = CGImageSourceCreateWithData(bytes as CFData, nil)
  else { return nil }
  return CGImageSourceCreateImageAtIndex(
    source, 0, [kCGImageSourceShouldCacheImmediately: true] as CFDictionary)
}

func recognize(_ image: CGImage, level: VNRequestTextRecognitionLevel, cpuOnly: Bool)
  -> [VNRecognizedTextObservation]
{
  let request = VNRecognizeTextRequest()
  request.recognitionLevel = level
  request.usesLanguageCorrection = false
  if cpuOnly, #available(macOS 14.0, *), let stages = try? request.supportedComputeStageDevices {
    for (stage, devices) in stages {
      let cpu = devices.first { device in
        if case .cpu = device { return true }
        return false
      }
      if let cpu { request.setComputeDevice(cpu, for: stage) }
    }
  }
  do {
    try VNImageRequestHandler(cgImage: image, options: [:]).perform([request])
  } catch {
    FileHandle.standardError.write(
      "ocr level \(level.rawValue) cpu \(cpuOnly): \(error)\n".data(using: .utf8)!)
  }
  return request.results ?? []
}

// One Hit per text line Tesseract finds (its TSV output, words grouped by
// block, paragraph and line), at the centre of the line, in screen points.
func tesseractHits(_ image: CGImage, bounds: CGRect) -> [Hit]? {
  let binary = ["/opt/homebrew/bin/tesseract", "/usr/local/bin/tesseract"]
    .first { FileManager.default.isExecutableFile(atPath: $0) }
  guard let binary else {
    FileHandle.standardError.write("tesseract not installed\n".data(using: .utf8)!)
    return nil
  }
  // Tesseract reads dark text on a light ground best, and misses small grey
  // labels (the onboarding "Next") on the app's dark screens: give it a 2x
  // grey copy with the light and dark swapped.
  let factor = 2
  let width = image.width * factor
  let height = image.height * factor
  guard let context = CGContext(
    data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width,
    space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue)
  else { FileHandle.standardError.write("tesseract: no grey context\n".data(using: .utf8)!); return nil }
  context.interpolationQuality = .high
  context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
  guard let pixels = context.data?.bindMemory(to: UInt8.self, capacity: width * height)
  else { FileHandle.standardError.write("tesseract: no pixel buffer\n".data(using: .utf8)!); return nil }
  for i in 0..<(width * height) { pixels[i] = 255 - pixels[i] }
  guard let prepared = context.makeImage() else { FileHandle.standardError.write("tesseract: no prepared image\n".data(using: .utf8)!); return nil }

  let file = FileManager.default.temporaryDirectory
    .appendingPathComponent("screen-ui-ocr-\(getpid()).png")
  defer { try? FileManager.default.removeItem(at: file) }
  guard let dest = CGImageDestinationCreateWithURL(file as CFURL, "public.png" as CFString, 1, nil)
  else { FileHandle.standardError.write("tesseract: no PNG destination\n".data(using: .utf8)!); return nil }
  CGImageDestinationAddImage(dest, prepared, nil)
  guard CGImageDestinationFinalize(dest) else { FileHandle.standardError.write("tesseract: PNG not written\n".data(using: .utf8)!); return nil }

  let task = Process()
  let pipe = Pipe()
  task.executableURL = URL(fileURLWithPath: binary)
  task.arguments = [file.path, "stdout", "--psm", "11", "tsv"]
  task.standardOutput = pipe
  task.standardError = FileHandle.nullDevice
  guard (try? task.run()) != nil else { FileHandle.standardError.write("tesseract: did not start\n".data(using: .utf8)!); return nil }
  let data = pipe.fileHandleForReading.readDataToEndOfFile()
  task.waitUntilExit()
  guard task.terminationStatus == 0, let tsv = String(data: data, encoding: .utf8) else {
    FileHandle.standardError.write("tesseract exit \(task.terminationStatus)\n".data(using: .utf8)!)
    return nil
  }

  let scaleX = Double(bounds.width) / Double(width)
  let scaleY = Double(bounds.height) / Double(height)
  struct Line { var words: [String] = []; var minX = Double.infinity; var minY = Double.infinity; var maxX = 0.0; var maxY = 0.0 }
  var lines: [String: Line] = [:]
  var order: [String] = []
  for row in tsv.split(separator: "\n").dropFirst() {
    let c = row.split(separator: "\t", omittingEmptySubsequences: false)
    guard c.count >= 12, c[0] == "5",
      let left = Double(c[6]), let top = Double(c[7]), let w = Double(c[8]), let h = Double(c[9])
    else { continue }
    let word = c[11].trimmingCharacters(in: .whitespaces)
    if word.isEmpty { continue }
    let key = byWord ? "word-\(order.count)" : "\(c[2])-\(c[3])-\(c[4])"
    if lines[key] == nil { order.append(key) }
    var line = lines[key] ?? Line()
    line.words.append(word)
    line.minX = min(line.minX, left); line.minY = min(line.minY, top)
    line.maxX = max(line.maxX, left + w); line.maxY = max(line.maxY, top + h)
    lines[key] = line
  }
  FileHandle.standardError.write(
    "tesseract: \(tsv.split(separator: "\n").count) rows, \(order.count) lines\n".data(using: .utf8)!)
  return order.compactMap { key in
    guard let line = lines[key] else { return nil }
    return Hit(
      text: line.words.joined(separator: " "),
      x: Double(bounds.minX) + (line.minX + line.maxX) / 2 * scaleX,
      y: Double(bounds.minY) + (line.minY + line.maxY) / 2 * scaleY)
  }
}

func screenText() -> [Hit] {
  let bounds = CGDisplayBounds(CGMainDisplayID())
  guard let image = captureScreen() else {
    FileHandle.standardError.write("cannot capture the screen\n".data(using: .utf8)!)
    exit(2)
  }
  // The runner is a VM without the Neural Engine, where the default compute
  // device can return no text at all; fall back to the CPU and the fast level.
  var results: [VNRecognizedTextObservation] = []
  for (level, cpuOnly) in [(VNRequestTextRecognitionLevel.accurate, false), (.accurate, true), (.fast, true)] {
    results = recognize(image, level: level, cpuOnly: cpuOnly)
    if !results.isEmpty { break }
  }
  func hit(_ text: String, _ box: CGRect) -> Hit {
    Hit(
      text: text,
      x: Double(bounds.minX) + Double(box.midX) * Double(bounds.width),
      y: Double(bounds.minY) + (1 - Double(box.midY)) * Double(bounds.height))
  }
  let visionHits: [Hit] = results.flatMap { obs -> [Hit] in
    guard let top = obs.topCandidates(1).first, !top.string.isEmpty else { return [] }
    if !byWord { return [hit(top.string, obs.boundingBox)] }
    return top.string.split(separator: " ").map { word in
      let part = try? top.boundingBox(for: word.startIndex..<word.endIndex)
      return hit(String(word), part?.boundingBox ?? obs.boundingBox)
    }
  }
  // Tesseract, installed by the test script, reads the same screenshot when
  // Vision finds nothing on the runner's paravirtual GPU.
  if visionHits.isEmpty, let hits = tesseractHits(image, bounds: bounds) {
    return hits
  }
  return visionHits
}

// The exact text first. A text of two or more words is then also found in other
// upper and lower case, because a style can change it on screen: the prompt
// "Update ready" of 2.0.9 shows as "Update Ready".
func find(_ target: String) -> Hit? {
  let hits = screenText()
  let exact = hits.last(where: { $0.text == target })
    ?? hits.last(where: { $0.text.hasPrefix(target) })
    ?? hits.last(where: { $0.text.contains(target) })
  if exact != nil || !target.contains(" ") { return exact }
  let lower = target.lowercased()
  return hits.last(where: { $0.text.lowercased() == lower })
    ?? hits.last(where: { $0.text.lowercased().contains(lower) })
}

func post(_ event: CGEvent?) {
  if event?.type != .keyDown, event?.type != .keyUp { event?.flags = [] }
  event?.post(tap: .cghidEventTap)
  usleep(30_000)
}

func click(_ x: Double, _ y: Double) {
  let p = CGPoint(x: x, y: y)
  post(CGEvent(mouseEventSource: nil, mouseType: .mouseMoved, mouseCursorPosition: p, mouseButton: .left))
  post(CGEvent(mouseEventSource: nil, mouseType: .leftMouseDown, mouseCursorPosition: p, mouseButton: .left))
  post(CGEvent(mouseEventSource: nil, mouseType: .leftMouseUp, mouseCursorPosition: p, mouseButton: .left))
}

func hover(_ x: Double, _ y: Double) {
  // Two moves: a page sees the pointer enter only when it moves inside too.
  for dx in [-2.0, 0.0] {
    let p = CGPoint(x: x + dx, y: y)
    post(CGEvent(mouseEventSource: nil, mouseType: .mouseMoved, mouseCursorPosition: p, mouseButton: .left))
  }
}

func rightClick(_ x: Double, _ y: Double) {
  let p = CGPoint(x: x, y: y)
  post(CGEvent(mouseEventSource: nil, mouseType: .mouseMoved, mouseCursorPosition: p, mouseButton: .left))
  post(CGEvent(mouseEventSource: nil, mouseType: .rightMouseDown, mouseCursorPosition: p, mouseButton: .right))
  post(CGEvent(mouseEventSource: nil, mouseType: .rightMouseUp, mouseCursorPosition: p, mouseButton: .right))
}

func drag(_ from: CGPoint, _ to: CGPoint) {
  post(CGEvent(mouseEventSource: nil, mouseType: .mouseMoved, mouseCursorPosition: from, mouseButton: .left))
  usleep(300_000)
  post(CGEvent(mouseEventSource: nil, mouseType: .leftMouseDown, mouseCursorPosition: from, mouseButton: .left))
  for step in 1...20 {
    let part = CGFloat(step) / 20
    let p = CGPoint(x: from.x + (to.x - from.x) * part, y: from.y + (to.y - from.y) * part)
    post(CGEvent(mouseEventSource: nil, mouseType: .leftMouseDragged, mouseCursorPosition: p, mouseButton: .left))
  }
  usleep(300_000)
  post(CGEvent(mouseEventSource: nil, mouseType: .leftMouseUp, mouseCursorPosition: to, mouseButton: .left))
}

// The app's capture shortcuts are Option and Shift with a letter or a digit.
let keys: [String: (code: CGKeyCode, flags: CGEventFlags)] = [
  "return": (36, []),
  "escape": (53, []),
  "cmdk": (40, .maskCommand),
  // Go to Folder in an open or save panel.
  "cmdshiftg": (5, [.maskCommand, .maskShift]),
  "optshifts": (1, [.maskAlternate, .maskShift]),
  "optshiftf": (3, [.maskAlternate, .maskShift]),
  "optshiftr": (15, [.maskAlternate, .maskShift]),
  "optshiftt": (17, [.maskAlternate, .maskShift]),
  "optshiftp": (35, [.maskAlternate, .maskShift]),
  "optshiftx": (7, [.maskAlternate, .maskShift]),
  "optshift1": (18, [.maskAlternate, .maskShift]),
  "optshift2": (19, [.maskAlternate, .maskShift]),
  "optshift3": (20, [.maskAlternate, .maskShift]),
  "optshift4": (21, [.maskAlternate, .maskShift]),
  "optshift5": (23, [.maskAlternate, .maskShift]),
  "optshift6": (22, [.maskAlternate, .maskShift]),
]

func key(_ code: CGKeyCode, _ flags: CGEventFlags = []) {
  let down = CGEvent(keyboardEventSource: nil, virtualKey: code, keyDown: true)
  down?.flags = flags
  post(down)
  let up = CGEvent(keyboardEventSource: nil, virtualKey: code, keyDown: false)
  up?.flags = flags
  post(up)
}

// Without flags of its own an event takes over the keys of the last shortcut: an
// "a" typed after Command+Shift+G opened Applications in the file panel.
func type(_ text: String) {
  for unit in text.utf16 {
    var u = unit
    let down = CGEvent(keyboardEventSource: nil, virtualKey: 0, keyDown: true)
    down?.flags = []
    down?.keyboardSetUnicodeString(stringLength: 1, unicodeString: &u)
    post(down)
    let up = CGEvent(keyboardEventSource: nil, virtualKey: 0, keyDown: false)
    up?.flags = []
    up?.keyboardSetUnicodeString(stringLength: 1, unicodeString: &u)
    post(up)
  }
}

let args = CommandLine.arguments
guard args.count >= 2 else { exit(64) }
switch args[1] {
case "text":
  for h in screenText() { print("\(Int(h.x)) \(Int(h.y)) \(h.text)") }
case "find", "findword", "hover", "click", "clickword", "rightclick":
  byWord = ["findword", "clickword", "rightclick"].contains(args[1])
  guard args.count >= 3, let hit = find(args[2]) else {
    print("not found")
    exit(1)
  }
  print("\(Int(hit.x)) \(Int(hit.y)) \(hit.text)")
  switch args[1] {
  case "find", "findword": break
  case "hover": hover(hit.x, hit.y)
  case "rightclick": rightClick(hit.x, hit.y)
  default: click(hit.x, hit.y)
  }
case "clickxy":
  click(Double(args[2]) ?? 0, Double(args[3]) ?? 0)
case "move":
  hover(Double(args[2]) ?? 0, Double(args[3]) ?? 0)
case "width":
  print(Int(CGDisplayBounds(CGMainDisplayID()).width))
case "drag":
  guard args.count >= 6 else { exit(64) }
  let p = args[2...5].map { Double($0) ?? 0 }
  drag(CGPoint(x: p[0], y: p[1]), CGPoint(x: p[2], y: p[3]))
case "scroll":
  // scroll <x> <y> <lines>: moves the pointer to x,y, then scrolls the view
  // under it; a positive count moves the content up (shows what is below).
  guard args.count >= 5, let lines = Int32(args[4]) else { exit(64) }
  let p = CGPoint(x: Double(args[2]) ?? 0, y: Double(args[3]) ?? 0)
  post(CGEvent(mouseEventSource: nil, mouseType: .mouseMoved, mouseCursorPosition: p, mouseButton: .left))
  for _ in 0..<abs(lines) {
    post(CGEvent(scrollWheelEvent2Source: nil, units: .line, wheelCount: 1, wheel1: lines > 0 ? -3 : 3, wheel2: 0, wheel3: 0))
  }
case "type":
  type(args[2])
case "key":
  guard args.count >= 3, let known = keys[args[2]] else { exit(64) }
  key(known.code, known.flags)
default:
  exit(64)
}
