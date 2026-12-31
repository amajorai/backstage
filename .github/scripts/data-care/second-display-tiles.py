"""Fills each display with colored, numbered tiles, behind every other window.
Called by second-display.ps1 with "left,top,width,height,main" for each display."""
import ctypes
import sys
import tkinter

COLORS = {"1": ("#1848c0", "#108848"), "0": ("#c02828", "#d87010")}
SIDE = 160
root = tkinter.Tk()
root.withdraw()
for place in sys.argv[1:]:
    for piece in place.split():
        left, top, width, height, main = piece.split(",")
        window = tkinter.Toplevel(root)
        window.overrideredirect(True)
        # Not the whole height: Windows puts the taskbar, and the tray icon on
        # it, behind a window that fills the display.
        window.geometry(f"{width}x{int(height) - 2}+{left}+{top}")
        canvas = tkinter.Canvas(window, width=width, height=height, highlightthickness=0)
        canvas.pack()
        number = 0
        for y in range(0, int(height), SIDE):
            for x in range(0, int(width), SIDE):
                number += 1
                canvas.create_rectangle(x, y, x + SIDE, y + SIDE, width=0, fill=COLORS[main][(x // SIDE + y // SIDE) % 2])
                canvas.create_text(x + SIDE // 2, y + SIDE // 2, text=str(number), fill="white", font=("Arial", 40, "bold"))
        window.update()
        ctypes.windll.user32.SetWindowPos(ctypes.windll.user32.GetParent(window.winfo_id()) or window.winfo_id(), 1, 0, 0, 0, 0, 0x13)
root.mainloop()
