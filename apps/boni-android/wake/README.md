# How `wake.bin` is made

The numbers with which Boni's Android app hears «Oye Boni» (docs/conversacion.md §3.7, D-124; `WakeDetector.kt`). They
are trained here from nothing: no network of anybody else's is inside. Nothing in this folder goes in the app or runs in
CI; it is run by hand when the detector is to be made better, on a computer with four cores and 16 GB, in about
two hours and a half.

```
pip install numpy scipy soundfile torch onnxruntime piper-tts sherpa-onnx
python voices.py <folder of voices>       # invented voices say it, and what sounds like it
python scenes.py train                    # each in a room, a noise, a television
python scenes.py test
python net.py first.pt
python mistaken.py first.pt               # what it took for the phrase in real speech, to learn from
python scenes.py train && python net.py net.pt first.pt
python measure.py net.pt
python export.py net.pt ../app/src/main/res/raw/wake.bin
```

Run them in a folder apart, which grows to some gigabytes, with the recordings of people reading in `speech/`:
[FLEURS](https://storage.googleapis.com/xtreme_translations/FLEURS102/es_419.tar.gz) (CC BY 4.0; `es_419`, `ca_es`,
`gl_es`, `pt_br`, `it_it`, `en_us`). The voices are releases of [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx/releases/tag/tts-models):

| Voice | Licence | For |
|---|---|---|
| `vits-piper-en_US-libritts_r-medium`, 904 speakers | CC BY 4.0 | training; its last 84 speakers, the test |
| `vits-piper-es_MX-ald-medium` | Unlicense | training |
| `vits-piper-es_ES-davefx-medium` | CC0 | training |
| `vits-piper-es_ES-carlfm-x_low` | public domain | training |
| `vits-piper-es_MX-claude-high` | Apache 2.0 | training |
| `vits-coqui-es-css10` | recordings in the public domain (CSS10) | training |
| `vits-piper-en_GB-vctk-medium`, 109 speakers | CC BY 4.0 | training |
| 28 voices of other languages (`OTHERS` in `voices.py`), which say it with their nearest sounds | CC0; `siwis`, `edresson` and `artur`, CC BY 4.0 | training |
| `sherpa-onnx-supertonic-3-tts-int8-2026-05-11` | OpenRAIL-M | five voices for training, five for the test |
| `vits-piper-es_ES-sharvard-medium`, a woman and a man | CC BY 3.0 | the test, and `wake.wav` of `WakeTest` |
| `vits-piper-ca_ES-upc_ona-medium`, `vits-piper-ca_ES-upc_pau-x_low` | CC BY-SA 3.0 ES | the test alone |
| `vits-piper-es_ES-miro-high`, `vits-mms-spa` | not for commerce | the test alone |

The owner's own voice is in none of it.

## How well it hears (2026-12-31)

Voices it never heard in training, all of them invented; nobody has tried it yet on a phone.

| At 0.95, the threshold in `WakeDetector.kt` | In a quiet room | With noise (10 dB) | With much noise (5 dB) |
|---|---|---|---|
| It wakes for «Oye Boni» | 87 % | 69 % | 62 % |
| It wakes for «Oye Boni, …» with an order after it | 87 % | 76 % | 66 % |
| It wakes for what sounds like it («Oye, Pony», «Oye, Bobi») | 3 % | 4 % | 5 % |

By itself, with people reading aloud one after another: never in 4.4 hours of Spanish, and 5 times in 9.3 hours of
Galician, Portuguese and Italian. The threshold was chosen with those Spanish hours, so the second figure is the fairer one:
about once every two hours of speech without a rest. At 0.9 it hears 91 % in quiet and 77 % with noise, and wakes by itself
0.9 times an hour of Spanish.
