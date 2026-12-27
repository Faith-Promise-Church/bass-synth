# Bass Synth

A live bass player for the left hand: real basses, classic synths, layers, patterns and a set list, played from a MIDI keyboard. Built to sit beside Pad16 and share its look.

There is no build step. The files in this repository are the app.

## Put it online

Settings, Pages, Source: **Deploy from a branch**, Branch: **main**, folder **/ (root)**, Save. A minute later it is at `https://faith-promise-church.github.io/bass-synth/`. Every push to `main` updates it.

## Play it on the iPad with the WIDI Master

Safari and Chrome on iPad have no MIDI. **MIDIWeb Browser** (App Store) adds it.

1. Plug the WIDI Master into the MIDI In and Out of the Nord and turn the Nord on.
2. In MIDIWeb Browser, connect the WIDI Master in its Bluetooth MIDI screen, then open the address above.
3. Press Start. The top bar shows the device name in green. If it says No MIDI, open Edit, MIDI and press Try again.

On a Mac, use Chrome: Edit, MIDI, **Connect Bluetooth MIDI**, or pair it in Audio MIDI Setup.

**Send clock** (Edit, MIDI, or tap the tempo) gives the Nord this app's tempo. The Stage 4 locks to it by itself, and only parts set to MST CLK follow. If Pad16 is also sending clock to the Nord, turn one of them off.

### If the Nord's tempo wanders

An iPad sends Bluetooth in slots about 11 ms apart, so clock over Bluetooth is never quite even, and the Stage 4 reacts to that. From steadiest to least:

1. **Tie each song to a Nord program, and leave clock off.** On the Nord, set the Master Clock tempo and store it in the program. In its MIDI menu set Program Change to Send and Receive. Then Edit, Set list, tap the song, **Learn**, and choose that program on the Nord. Opening the song calls it up, tempo included. It works the other way too.
2. **USB cable from the iPad to the Nord.** Clock takes the cable by itself when it is there. To keep it on Bluetooth, use Send to in Edit, MIDI.
3. **Clock over Bluetooth**, with the Nord on its newest OS. Try "Let the browser time the pulses" and keep whichever is steadier.

### If it feels late

1. Do not send the audio over Bluetooth or AirPlay. Use the headphone jack or a USB interface.
2. Edit, Setup, **Check the delay**. Then compare the keys on the screen with the keys on the Nord: if only the Nord is late, it is the MIDI link.
3. Leave **Play in silent mode** off, and make sure the iPad is not in silent mode.
4. Try with **Send clock** off. Over Bluetooth, clock shares the Bluetooth link with your notes.
5. With a pattern on, a key pressed late in a step waits for the next one. That is the pattern keeping time.

MIDIWeb Browser may not keep a copy for offline use the way Safari does. Open the app on wifi before the set and leave it open. Save a backup now and then (Edit, Setup).

## Sounds

| Sound | What it is |
| --- | --- |
| Upright | A recorded 1958 double bass, plucked, 3 strengths |
| P-Bass finger, P-Bass pick | Recorded basses, voiced toward a P-Bass (see Credits) |
| Minimoog | 3 oscillators into a saturating four-pole ladder |
| OB | 2 oscillators, unison, smooth filter at 12 or 24 dB |
| Juno | Saw, pulse with width movement, sub, clean four-pole; the Juno chorus is in Effects |
| Korg MS-20 | High-pass into a low-pass that screams |
| Basic oscillators | Sine, triangle, saw, square, pulse |

A patch holds up to **4 layers**. Each has its own level, octave, ADSR envelope, equalizer (low cut, low, two mids, high, high cut) and a switch for whether it goes through the effects, so a sub layer can stay clean under a chorused one. 20 factory patches are included.

**Effects**: drive (warm, tube, fuzz), envelope filter, phaser, chorus (Juno I, II, both, or wide), delay in time with the tempo, reverb. "Keep the lows solid" sends everything under a chosen frequency around the moving effects. After that comes the **bus compressor** and a limiter that adds no delay.

## Perform

- **Set list**: tap a song, or use the arrows, a page-turner pedal or a program change. Each song has its own name, tempo, time signature and note to self. The old sound rings until you let go of the key.
- **Sections** (Verse, Chorus, Bridge, Down, up to 8 per patch): each holds a pattern, an arp, or plain keys. Press one and it takes over on the next bar. **Pattern** turns them all on or off. They can also change on the beat or at once.
- **Fade in, Fade out**: the time beside each button is yours to set, in seconds or bars. Press again to come straight back to full. Fade out can stop the pattern when it reaches silence.
- **Layer levels, Tone, Master**, and the octagon for **Panic**.

## Keys

Edit, Keys and fades: lowest note or last note, the range of keys that plays the bass (set it by pressing two keys), octave shift, pedal, legato, glide, bend range, and what the mod wheel does. Any button, pedal or knob can be tied to a control in Edit, MIDI.

## Patterns

Tap a step for a note, drag it for the interval, press Hold to lengthen the note before it. Intervals follow the key you hold, so one pattern works for the whole progression. **Play it in** records steps from the keyboard. Starter patterns cover 4/4 and 6/8.

## Click and split output

Edit, Master and click: turn on **Split output** for bass on the left and click on the right. No click ever reaches the left side. Five click tones, subdivisions, levels for accent, beat and subdivision, and a count-in.

## Work on it

```
npm run dev            # http://localhost:5173
npm test               # the engine, measured: tuning, timing, fades, note rules, clock, saved data (needs ffmpeg)
npm run test:browser   # plays the whole app in Chrome (needs python playwright)
```

| Folder | What is there |
| --- | --- |
| `js/engine/` | All sound and timing, on the audio thread. No browser code, so the tests run it directly |
| `js/midi.js`, `js/clockout.js` | MIDI in, clock out |
| `js/model.js` | Factory patches, starter patterns, defaults |
| `js/ui/` | Screens |
| `tools/prepare-samples.py` | How the recordings were trimmed, tuned, voiced and looped |

When a file is added, list it in `sw.js` so it works offline.

## Credits

Finger and pick: [Black And Blue Basses](https://github.com/sfzinstruments/karoryfer.black-and-blue-basses). Upright: [Meatbass](https://github.com/sfzinstruments/karoryfer.meatbass). Both by Karoryfer Samples, public domain (CC0 1.0). The finger bass is a Washburn AB-95 on its neck pickup and the picked one is a parts bass on its bridge pickup; neither is a Fender. Typeface: Barlow (SIL OFL 1.1). The synths are modeled in code. Product names describe the sound each one aims for; this project is not affiliated with those companies.

Code: MIT.
