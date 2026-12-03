// Small UI driver for the vault upgrade test (macOS runner).
// Finds text on screen with Vision OCR and clicks or types like a user, so the
// test does not depend on the accessibility tree of the web view.
//   screen-ui find <text>       print "x y" of the text, exit 1 if absent
//   screen-ui click <text>      click the text (last match if it shows twice)
//   screen-ui clickxy <x> <y>   click a point
//   screen-ui type <string>     type a string
//   screen-ui key <return|cmdk> press a key
//   screen-ui text              print all text on screen, one line each
import AppKit
import CoreGraphics
import CoreML
import Foundation
import ImageIO
import Vision

struct Hit { let text: String; let x: Double; let y: Double }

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
  guard task.terminationStatus == 0,
    let source = CGImageSourceCreateWithURL(file as CFURL, nil)
  else { return nil }
  return CGImageSourceCreateImageAtIndex(source, 0, nil)
}

func recognize(_ image: CGImage, level: VNRequestTextRecognitionLevel, cpuOnly: Bool)
  -> [VNRecognizedTextObservation]
{
  let request = VNRecognizeTextRequest()
  request.recognitionLevel = level
  request.usesLanguageCorrection = false
  if cpuOnly, #available(macOS 14.0, *), let stages = try? request.supportedComputeStageDevices() {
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
  return results.compactMap { obs in
    guard let top = obs.topCandidates(1).first else { return nil }
    let box = obs.boundingBox
    return Hit(
      text: top.string,
      x: Double(bounds.minX) + Double(box.midX) * Double(bounds.width),
      y: Double(bounds.minY) + (1 - Double(box.midY)) * Double(bounds.height))
  }
}

func find(_ target: String) -> Hit? {
  let hits = screenText()
  return hits.last(where: { $0.text == target })
    ?? hits.last(where: { $0.text.hasPrefix(target) })
    ?? hits.last(where: { $0.text.contains(target) })
}

func post(_ event: CGEvent?) {
  event?.post(tap: .cghidEventTap)
  usleep(30_000)
}

func click(_ x: Double, _ y: Double) {
  let p = CGPoint(x: x, y: y)
  post(CGEvent(mouseEventSource: nil, mouseType: .mouseMoved, mouseCursorPosition: p, mouseButton: .left))
  post(CGEvent(mouseEventSource: nil, mouseType: .leftMouseDown, mouseCursorPosition: p, mouseButton: .left))
  post(CGEvent(mouseEventSource: nil, mouseType: .leftMouseUp, mouseCursorPosition: p, mouseButton: .left))
}

func key(_ code: CGKeyCode, _ flags: CGEventFlags = []) {
  let down = CGEvent(keyboardEventSource: nil, virtualKey: code, keyDown: true)
  down?.flags = flags
  post(down)
  let up = CGEvent(keyboardEventSource: nil, virtualKey: code, keyDown: false)
  up?.flags = flags
  post(up)
}

func type(_ text: String) {
  for unit in text.utf16 {
    var u = unit
    let down = CGEvent(keyboardEventSource: nil, virtualKey: 0, keyDown: true)
    down?.keyboardSetUnicodeString(stringLength: 1, unicodeString: &u)
    post(down)
    let up = CGEvent(keyboardEventSource: nil, virtualKey: 0, keyDown: false)
    up?.keyboardSetUnicodeString(stringLength: 1, unicodeString: &u)
    post(up)
  }
}

let args = CommandLine.arguments
guard args.count >= 2 else { exit(64) }
switch args[1] {
case "text":
  for h in screenText() { print("\(Int(h.x)) \(Int(h.y)) \(h.text)") }
case "find", "click":
  guard args.count >= 3, let hit = find(args[2]) else {
    print("not found")
    exit(1)
  }
  print("\(Int(hit.x)) \(Int(hit.y)) \(hit.text)")
  if args[1] == "click" { click(hit.x, hit.y) }
case "clickxy":
  click(Double(args[2]) ?? 0, Double(args[3]) ?? 0)
case "type":
  type(args[2])
case "key":
  switch args[2] {
  case "return": key(36)
  case "cmdk": key(40, .maskCommand)
  default: exit(64)
  }
default:
  exit(64)
}
