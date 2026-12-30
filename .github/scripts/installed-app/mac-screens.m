// Displays and windows for the capture tests on a macOS runner (Refs #165).
//   mac-screens list                     every display: id, place and size in points, size in pixels
//   mac-screens windows <pid>            windows of a process that are on the screen, also those that
//                                        hide from screenshots: layer, x, y, width, height, sharing, title
//   mac-screens pattern                  fills every display with colored tiles, under all windows of
//                                        apps: blue and green on the main one, red and orange on others
//   mac-screens display <w> <h> <scale>  a virtual display right of the main one, until this ends
#import <AppKit/AppKit.h>
#import <CoreGraphics/CoreGraphics.h>

// Private classes of CoreGraphics, as in Chromium's virtual_display_mac_util.mm.
@interface CGVirtualDisplayMode : NSObject
- (instancetype)initWithWidth:(NSUInteger)width height:(NSUInteger)height refreshRate:(double)rate;
@end
@interface CGVirtualDisplaySettings : NSObject
@property(nonatomic) unsigned int hiDPI;
@property(retain, nonatomic) NSArray *modes;
@end
@interface CGVirtualDisplayDescriptor : NSObject
@property(retain, nonatomic) dispatch_queue_t queue;
@property(retain, nonatomic) NSString *name;
@property(nonatomic) unsigned int maxPixelsWide, maxPixelsHigh, serialNum, productID, vendorID;
@property(nonatomic) CGSize sizeInMillimeters;
@property(nonatomic) CGPoint redPrimary, greenPrimary, bluePrimary, whitePoint;
@end
@interface CGVirtualDisplay : NSObject
@property(readonly, nonatomic) unsigned int displayID;
- (instancetype)initWithDescriptor:(CGVirtualDisplayDescriptor *)descriptor;
- (BOOL)applySettings:(CGVirtualDisplaySettings *)settings;
@end

static void list(void) {
  CGDirectDisplayID ids[16];
  uint32_t count = 0;
  CGGetActiveDisplayList(16, ids, &count);
  for (uint32_t i = 0; i < count; i++) {
    CGRect b = CGDisplayBounds(ids[i]);
    CGDisplayModeRef mode = CGDisplayCopyDisplayMode(ids[i]);
    printf("%s %u %.0f %.0f %.0f %.0f %zu %zu\n", CGDisplayIsMain(ids[i]) ? "main" : "second", ids[i], b.origin.x, b.origin.y,
           b.size.width, b.size.height, CGDisplayModeGetPixelWidth(mode), CGDisplayModeGetPixelHeight(mode));
    CGDisplayModeRelease(mode);
  }
  fflush(stdout);
}

static void windows(int pid) {
  NSArray *all = CFBridgingRelease(CGWindowListCopyWindowInfo(kCGWindowListOptionOnScreenOnly, kCGNullWindowID));
  for (NSDictionary *w in all) {
    if ([w[(id)kCGWindowOwnerPID] intValue] != pid) continue;
    CGRect b;
    CGRectMakeWithDictionaryRepresentation((CFDictionaryRef)w[(id)kCGWindowBounds], &b);
    printf("%d %.0f %.0f %.0f %.0f sharing=%d %s\n", [w[(id)kCGWindowLayer] intValue], b.origin.x, b.origin.y, b.size.width,
           b.size.height, [w[(id)kCGWindowSharingState] intValue], [w[(id)kCGWindowName] UTF8String] ?: "");
  }
}

// Tiles of 160 points, no two neighbours the same, so a part of the picture
// shows where it was taken. No tile is black, white, red or amber like the toolbar.
@interface Tiles : NSView
@property BOOL isMain;
@end
@implementation Tiles
- (BOOL)isFlipped { return YES; }
- (void)drawRect:(NSRect)rect {
  for (int row = 0; row * 160 < self.bounds.size.height; row++)
    for (int column = 0; column * 160 < self.bounds.size.width; column++) {
      double a = (column * 5 % 8) / 8.0, b = (row * 3 % 5) / 5.0;
      NSColor *color = self.isMain ? [NSColor colorWithDeviceRed:0.18 green:0.35 + 0.35 * a blue:0.45 + 0.35 * b alpha:1]
                                   : [NSColor colorWithDeviceRed:0.70 + 0.12 * b green:0.30 + 0.25 * a blue:0.15 alpha:1];
      [color setFill];
      NSRectFill(NSMakeRect(column * 160, row * 160, 160, 160));
    }
}
@end

static NSMutableArray<NSWindow *> *shown;
static void paint(void) {
  for (NSWindow *window in shown) [window orderOut:nil];
  [shown removeAllObjects];
  for (NSScreen *screen in NSScreen.screens) {
    CGDirectDisplayID display = [screen.deviceDescription[@"NSScreenNumber"] unsignedIntValue];
    NSWindow *window = [[NSWindow alloc] initWithContentRect:screen.frame styleMask:NSWindowStyleMaskBorderless
                                                     backing:NSBackingStoreBuffered defer:NO];
    window.releasedWhenClosed = NO;
    window.level = NSNormalWindowLevel - 1;
    window.ignoresMouseEvents = YES;
    window.collectionBehavior = NSWindowCollectionBehaviorCanJoinAllSpaces | NSWindowCollectionBehaviorStationary;
    Tiles *tiles = [[Tiles alloc] initWithFrame:NSMakeRect(0, 0, screen.frame.size.width, screen.frame.size.height)];
    tiles.isMain = CGDisplayIsMain(display);
    window.contentView = tiles;
    [window setFrame:screen.frame display:YES];
    [window orderFrontRegardless];
    [shown addObject:window];
  }
}

static int display(unsigned width, unsigned height, unsigned scale) {
  Class D = NSClassFromString(@"CGVirtualDisplayDescriptor"), S = NSClassFromString(@"CGVirtualDisplaySettings"),
        M = NSClassFromString(@"CGVirtualDisplayMode"), V = NSClassFromString(@"CGVirtualDisplay");
  if (!D || !S || !M || !V) { puts("this macOS has no virtual displays"); return 1; }
  CGVirtualDisplayDescriptor *descriptor = [[D alloc] init];
  descriptor.queue = dispatch_get_main_queue();
  descriptor.name = @"Test display";
  descriptor.maxPixelsWide = width * scale;
  descriptor.maxPixelsHigh = height * scale;
  descriptor.sizeInMillimeters = CGSizeMake(600, 340);
  descriptor.vendorID = 0x1234;
  descriptor.productID = 0x5678;
  descriptor.serialNum = 1;
  // The colors of sRGB.
  descriptor.redPrimary = CGPointMake(0.64, 0.33);
  descriptor.greenPrimary = CGPointMake(0.30, 0.60);
  descriptor.bluePrimary = CGPointMake(0.15, 0.06);
  descriptor.whitePoint = CGPointMake(0.3127, 0.3290);
  static CGVirtualDisplay *made;
  made = [[V alloc] initWithDescriptor:descriptor];
  CGVirtualDisplaySettings *settings = [[S alloc] init];
  settings.hiDPI = scale > 1;
  NSMutableArray *modes = [NSMutableArray array];
  if (scale > 1) [modes addObject:[[M alloc] initWithWidth:width * scale height:height * scale refreshRate:60]];
  [modes addObject:[[M alloc] initWithWidth:width height:height refreshRate:60]];
  settings.modes = modes;
  if (!made || ![made applySettings:settings]) { puts("the virtual display was not made"); return 1; }
  sleep(3);
  CGDirectDisplayID key = made.displayID;
  NSDictionary *wide = @{(id)kCGDisplayShowDuplicateLowResolutionModes : @YES};
  NSArray *all = CFBridgingRelease(CGDisplayCopyAllDisplayModes(key, (CFDictionaryRef)wide));
  CGDisplayModeRef best = NULL;
  for (id one in all) {
    CGDisplayModeRef mode = (__bridge CGDisplayModeRef)one;
    printf("mode %zu x %zu, %zu x %zu pixels\n", CGDisplayModeGetWidth(mode), CGDisplayModeGetHeight(mode),
           CGDisplayModeGetPixelWidth(mode), CGDisplayModeGetPixelHeight(mode));
    if (CGDisplayModeGetWidth(mode) == width && CGDisplayModeGetPixelWidth(mode) == width * scale) best = mode;
  }
  CGDisplayConfigRef change;
  CGBeginDisplayConfiguration(&change);
  CGConfigureDisplayMirrorOfDisplay(change, key, kCGNullDirectDisplay);
  if (best) CGConfigureDisplayWithDisplayMode(change, key, best, NULL);
  CGConfigureDisplayOrigin(change, key, (int32_t)CGDisplayBounds(CGMainDisplayID()).size.width, 0);
  printf("placed: %d\n", CGCompleteDisplayConfiguration(change, kCGConfigureForSession));
  sleep(2);
  list();
  puts("ready");
  fflush(stdout);
  return 0;
}

int main(int argc, char **argv) {
  @autoreleasepool {
    NSString *what = argc > 1 ? @(argv[1]) : @"";
    if ([what isEqual:@"list"]) { list(); return 0; }
    if ([what isEqual:@"windows"] && argc > 2) { windows(atoi(argv[2])); return 0; }
    [NSApplication sharedApplication];
    NSApp.activationPolicy = NSApplicationActivationPolicyAccessory;
    if ([what isEqual:@"pattern"]) {
      shown = [NSMutableArray array];
      [NSNotificationCenter.defaultCenter addObserverForName:NSApplicationDidChangeScreenParametersNotification object:nil
                                                       queue:NSOperationQueue.mainQueue
                                                  usingBlock:^(NSNotification *n) { paint(); }];
      paint();
    } else if ([what isEqual:@"display"] && argc > 4) {
      if (display(atoi(argv[2]), atoi(argv[3]), atoi(argv[4]))) return 1;
    } else {
      return 64;
    }
    [NSApp run];
  }
  return 0;
}
