# Cuts by words and silences in the video editor: titles stay on their picture
# (#197), a cut is plain (#199), and a locked Video lane does not change (#200).
. "$PSScriptRoot\linea.ps1"
# Windows lists the words as plain texts in the list of the transcript.
function Word($text) {
  try { (Find '^Transcript\. Click a word').GetCurrentPattern([Windows.Automation.ScrollItemPattern]::Pattern).ScrollIntoView(); Start-Sleep 1 } catch {}
  Click "^$text\s*$" 'Text'
}
function Silences { Click '^Find (silences|again)$' 'Button'; $found = WaitFor '^Cut [1-9]\d* silences?$' 120 'Button'; Shot '21-silences'; if ($found) { Say $found.Current.Name; ClickEl $found }; [bool]$found }

OpenLine; $old = State

# ---------- Unlocked: words and silences ----------
Word 'bravo'; Click '^Cut 1 word$' 'Button'; $cut = State; Shot '21-word-cut'; Dump '21-word-cut'
Check 'a word is cut from the video' ($cut.clips.Count -eq 3 -and (Length $cut) -lt (Length $old) - 900)
Check 'word cut: a later title stays on its picture (#197)' ((Near $cut.titles.Two.picture 16500) -and $cut.titles.Two.start -lt 15600)
Check 'word cut: a title on a locked lane stays at its time (#197)' ($cut.titles.Fixed.start -eq 24000)
Check 'word cut: the new cut has no transition and no fades (#199)' (Plain $cut)
Click '^Restore 1 word$' 'Button'; $s = State
Check 'Restore brings the word back, and the title with it (#197)' ((Near (Length $s) (Length $old)) -and (Near $s.titles.Two.start 16500) -and (Near $s.titles.Two.picture 16500))
Keys '{ESC}'; Keys '^z'; Keys '^z'; Check 'two undos give the video as it was' ((Text (State)) -eq (Text $old))

Check 'silences are found' (Silences); $s = State; Shot '21-silences-cut'
Check 'the silences are cut' ($s.clips.Count -gt 3 -and (Length $s) -lt (Length $old) - 3000)
Check 'silences: a title over speech stays on its picture (#197)' ((Near $s.titles.Two.picture 16500) -and -not (Near $s.titles.Two.start 16500))
Check 'silences: a title on a locked lane stays at its time (#197)' ($s.titles.Fixed.start -eq 24000)
Check 'silences: the new cuts have no transition and no fades (#199)' (Plain $s)
Keys '^z'; Check 'one undo brings the silences back' ((Text (State)) -eq (Text $old))

# ---------- Locked Video lane (#200) ----------
Word 'bravo'; Click '^Cut 1 word$' 'Button'; $cut = State; Check 'a word is cut again' ($cut.clips.Count -eq 3)
Click '^Lock Video$' 'Button'; Start-Sleep 2; Shot '21-locked'
function Same2($what) { Check "Video lane locked: $what changes nothing (#200)" ($cut.clips.Count -eq 3 -and (Text (State)) -eq (Text $cut)) }
Click '^Restore 1 word$' 'Button'; Same2 'Restore'
Word 'delta'; Click '^Cut 1 word$' 'Button'; Same2 'Cut word'
Click '^Keep only these$' 'Button'; Same2 'Keep only these'
Word 'delta'; Keys '{DELETE}'; Same2 'Delete on a word'
Check 'silences are found with the lane locked' (Silences); Same2 'Cut silences'
Click '^Lock Video$' 'Button'; Start-Sleep 2
Word 'bravo'; Click '^Restore 1 word$' 'Button'; $s = State
Check 'unlocked again, Restore works' (Near (Length $s) (Length $old))
NotTested 'Cut filler words on a locked lane' 'it first downloads a listening model, and a computer voice has no filler words'
CloseApp
