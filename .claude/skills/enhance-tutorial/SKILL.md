---
name: enhance-tutorial
description: Enhance a recorded technical tutorial for the Chanukya AI YouTube channel - hook, opening title, subtle zooms and highlights, full-screen topic transitions, like/share/subscribe buttons and key takeaways - while keeping the original voice, screen recording and explanations. Use when the user gives a screen recording or tutorial video to polish for YouTube.
argument-hint: "<video path> [additional instructions]"
---

# Enhance a tutorial recording

Polish the recording; do not remake it. The voice, the screen recording and every explanation stay. The beginning matters most, then the ending. Edit the middle only where it helps the viewer.

All commands: `node .claude/skills/enhance-tutorial/scripts/enhance.mjs <command> "<video>"`, run from the repo root. Output goes to `<video name>-enhanced/` beside the video. The original is only ever read. Needs Node, FFmpeg 8 or later (with the `whisper` filter), and internet for the first run.

## 1. Get the video

Input: `$ARGUMENTS`

- **Video path** (required): the first part, with or without quotes. It may contain spaces and ends in a video extension.
- **Additional instructions** (optional): everything after the path, for example `"C:\Videos\demo.mp4" no hook, title: Testing AI Agents, more zooms on the terminal`. They apply to this video only and override the defaults in section 3. They do not override the Limits below: if one conflicts, say so and ask. Repeat them in the approval message with how each was applied. If there are none, use the defaults and do not ask for any.

If the user did not give a path, ask: "What is the full path of your recording?" Ask for nothing else yet. Assume English; if the speech is not English, pass `--model small --language <code>` to `analyze`.

## 2. Understand it

1. `probe` prints the format and saves four frames with a 0.1 grid. **Look at them** and read off the webcam box as fractions `x,y,w,h`, tight to its edges. It is usually in a top corner. If it goes full screen at some point, put no zooms or highlights there.
   - **Webcam moves:** find when, and pass every position with its start second: `"x,y,w,h,0;x,y,w,h,275.8"`. Keep the box about 2 px inside the real edges.
   - **Not 16:9:** `probe` stops. Find out why (often an empty strip along one edge) and tell the user the options. This user has agreed to the following for their recordings, which all have a black strip at the bottom: check that the strip is empty in the **whole** video, then `prepare --crop w:h:x:y` to drop only that strip. It scales evenly and fills the rest with navy margins. Never stretch, and never crop real content.
   - **Private details:** look for email addresses, inbox tabs, keys, tokens and passwords on screen. This user wants their email address hidden. Find the exact first and last frame, then `prepare --cover "from,to,x,y,w,h,RRGGBB;..."` (source pixels, colour sampled from around it). Tell the user about anything else you find. `--crop` and `--cover` go in one `prepare` call; later commands use its result automatically, so read webcam and edit boxes from the prepared picture.
2. `analyze --webcam x,y,w,h` (or `--webcam none`) writes `analysis.md` (transcript, pauses, static stretches, screen changes) and contact sheets with a frame every 20 seconds. Run it in the background: allow several minutes for a 25-minute video.
3. Read all of `analysis.md` and view every contact sheet. Speech recognition mishears technical words (for example "PlayRite" for Playwright): use the correct spelling on screen.

## 3. Choose the edits

Write `edits.json` in the work folder. Times are seconds in the original recording; boxes are fractions of the frame.

```json
{
  "hook": { "start": 62.1, "end": 69.4 },
  "title": { "title": "Validate AI Agents with Playwright", "subtitle": "Grounding and hallucination checks" },
  "overview": { "start": 8, "end": 15, "heading": "In this video", "items": ["Grounding", "Hallucination checks"], "position": "bl" },
  "zooms": [{ "start": 95, "end": 112, "box": { "x": 0.06, "y": 0.21, "w": 0.42, "h": 0.24 }, "why": "explains checkGrounding" }],
  "highlights": [{ "start": 101, "end": 106, "box": { "x": 0.07, "y": 0.42, "w": 0.33, "h": 0.04 }, "style": "spotlight", "why": "the key assertion" }],
  "labels": [{ "start": 200, "end": 205, "text": "Always test with real data", "position": "bl" }],
  "transitions": [{ "at": 180.4, "title": "Hallucination checks" }],
  "cta": { "start": 877.0, "like": 877.3, "share": 878.9, "subscribe": 880.7, "end": 884.0 },
  "end": { "takeaways": ["Compare answers with real catalog data", "Ask questions that have no answer"] }
}
```

**Beginning**
- **Hook:** find one strong line of 3 to 12 seconds: a surprising result, a clear problem or a bold claim that makes sense on its own. It plays before the title and again in its normal place, so prefer one from later in the video. Start and end it in pauses. If no line is truly strong, set `"hook": null` and the title comes first. Never force a weak hook.
- **Title:** under 45 characters, says what the viewer gets. The subtitle is one short phrase.
- **Overview:** 2 to 4 short items while the speaker introduces the topic. Leave it out if it would cover something important.

**Middle**
- **Zoom** when the speaker discusses a particular piece of code, output or UI. Frame the whole block being discussed. Scale is chosen automatically, up to 1.6x. Start about 0.5s before the words and end after the point is made.
- **Highlight** the exact line or value as it is mentioned: a plain box by default, `"style": "spotlight"` (dims the rest) only for the few most important points. It may sit inside a zoom. Its box stays in original coordinates.
- **Static screen:** every stretch listed in `analysis.md` must have a zoom or highlight, and long ones need something about every 45 to 60 seconds, following what is being said.
- **Labels** are rare: a term or rule worth remembering that is not already on screen.
- **Transitions** only at real topic changes, usually 3 to 7 in a 20-minute video. Set `at` to the middle of a listed pause of 0.5s or more. The slide stays about 2.6 seconds. The recording is held still for 1 second under it, so nothing is cut or hidden and each transition adds 1 second. This user finds shorter slides too quick.
- No more than about 3 edits a minute. If an edit does not help understanding, leave it out. The screen must not scroll or change under a zoom or highlight: check frames at its start and end.

**Ending**
- **Like, Share, Subscribe (`cta`):** near the end of every video the speaker asks viewers to like, share and subscribe. Show the styled buttons at that moment, each arriving as its word is spoken. Find the sentence in the transcript, then run `words --range start,end` around it for the time of each word. Start about 0.3s before "like" and end 2 to 3 seconds after "subscribe". Keep other edits clear of it. If the speaker really does not say it, leave `cta` out and tell the user.
- **End screen:** only the key takeaways, on screen for 8 seconds. No "watch next" box, subscribe circle or any other placeholder.
- **Takeaways:** 2 or 3, each under 55 characters, taken from what the speaker said. Never add claims that are not in the recording.

**Get boxes right:** run `frames --at 95,101,112` for every zoom and highlight and read the box from the grid. Never guess coordinates from a contact sheet.

Then run `check`. Fix every ERROR. Fix each WARN or have a reason to keep it.

## 4. Get approval

Run `stills` and **look at every image**: the box surrounds the right text, nothing important is covered, no text is cut off, spelling is right. Fix and rerun until correct.

Then show the user a short table (time, edit, reason), the hook line quoted, the title, the takeaways and the stills folder. **Wait for approval before the full build.** For the first video, or if they want to see motion, offer a sample: `build --range 90,150`.

## 5. Build and check

1. `build` in the background. Finished parts are reused, so a rerun after a small change is much faster, and an interrupted build continues.
2. `verify` compares the result with the original: format, length, loudness, voice sync and untouched picture. Every line must say PASS. Report any FAIL honestly.
3. Look at a few frames of the finished file, including one transition.

Give the user the finished file, `chapters.txt` (ready to paste in the YouTube description).

## Limits

- Voice only: no music, sound effects, AI voice, filters or volume changes.
- No AI-generated images or video, and no paid credits.
- **Never trim pauses, silences or anything else.** Recordings are already trimmed before they arrive and the remaining pauses are intentional. Do not suggest cutting them either. The full recording plays once, start to finish, at its original speed; the only added time is the hook, the cards and the 1-second hold under each transition.
- Never reorder the recording or crop real content.
- Do not delete the work folder without asking. `segments/` is the large part; it can go once the user is happy.
- Low memory: ask the user to close other apps, and pass `--jobs 1`.
- Look and wording of the cards: `templates/`. Style is dark navy `#0a1224` with cyan `#22d3ee`.
