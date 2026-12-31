"""Invented voices that say «Oye Boni», what sounds like it, and other things: `python voices.py <folder of voices>`.

Leaves `voices.pkl`: a list of (kind, "train" or "test", whose, text, samples at 16,000 a second). The voices, where each
comes from and its licence are in README.md. No voice of the test is heard in training.
"""

import csv
import glob
import multiprocessing as mp
import os
import pickle
import random
import sys
from functools import lru_cache
from math import gcd

import numpy as np
from scipy.signal import resample_poly

WAKE = ["Oye Boni.", "Oye, Boni.", "¡Oye Boni!", "Oye Boni,", "¡Oye, Boni!", "Oye Boni", "¿Oye Boni?"]
CALL = ["Oye Boni, ", "Oye, Boni, ", "Oye Boni "]
ORDERS = """apunta que mañana tengo que comprar pilas.|¿qué tengo hoy?|crea una nota.|pon una cita a las cinco.|¿cuánto he
gastado este mes?|recuérdame llamar a mi madre.|añade leche a la compra.|busca la receta de las lentejas.|una cosa.|ayer
pagué doce euros.|hazme un resumen.|enséñame las tareas.""".replace("\n", " ").split("|")
ALIKE = """Oye bonita.|Oye, bonito día.|Oye Toni.|Oye Moni.|Oye Sonia.|Oye Borja.|Oye, ¿y eso?|Oye, voy ya.|Oye, ponme
uno.|Oye, buenas.|Oye, venid.|Oye, ven aquí.|Hoy es bonito.|Hola Boni.|Boni.|Oye.|Hoy he venido.|Oye, bueno, ni idea.|Oye,
vale.|Oye, ¿bonito o feo?|Oye Bea.|Oye Rubén.|Oye, ponlo ahí.|Oye, dónde está.|Oye, y ponía eso.|El boniato está
bueno.|Oye, bonificación.|Hoy viene Toni.|Oye, Jony.|Oye, Antonio.|Rosalía y Boni.|Boni vino ayer.|Con Boni hablo
mañana.|Oye, vámonos.|Oye, corre.|Oye, Noni.|Oye, Bobi.|Oye, Bonanza.|Oye, Vane.|Ollé Mónica.|Yo voy ni loco.|Hay un bonito
parque.|Se oye bonito.|Oye, abónate.|Oye, no.|Oye, mira.|Oye, Pony.|Doña Boni.|Okey Google.|Hey Siri.|Alexa, para.|Oye
Siri.""".replace("\n", " ").split("|")
# Voices of other languages say it with their own sounds, the nearest they have to each of Spanish: many throats, and accents.
NEAR = {
    "o": "oɔ", "e": "eɛ", "a": "aɑɐ", "β": "b", "ð": "d", "ɣ": "ɡ", "ʝ": "ʝj", "ʎ": "ʎj", "ɲ": "ɲn", "θ": "s", "x": "xhç",
    "ɾ": "ɾrɹʁ", "r": "rɾɹʁ", "ʃ": "ʃʂs", "ŋ": "ŋn", "w": "wvu", "ɡ": "ɡk", "z": "zs",
}  # fmt: skip
CYRILLIC = str.maketrans(dict(zip("abcdefghijklmnopqrstuvwxyzñáéíóú", "абкдефгхийклмнопкрстуввксизнаеиоу")))
GREEK = str.maketrans(dict(zip("abcdefghijklmnopqrstuvwxyzñáéíóú", "αβκδεφγχιικλμνοπκρστουβξυζνάέίόύ")))
OTHERS = [
    "cs_CZ-jirka-medium",
    "de_DE-kerstin-low",
    "de_DE-thorsten-medium",
    "de_DE-thorsten_emotional-medium:8",
    "el_GR-rapunzelina-low",
    "fi_FI-harri-medium",
    "fr_FR-gilles-low",
    "fr_FR-siwis-medium",
    "hu_HU-anna-medium",
    "hu_HU-berta-medium",
    "hu_HU-imre-medium",
    "lv_LV-aivars-medium",
    "no_NO-talesyntese-medium",
    "pl_PL-darkman-medium",
    "pl_PL-gosia-medium",
    "pl_PL-mc_speech-medium",
    "pt_BR-cadu-medium",
    "pt_BR-edresson-low",
    "pt_BR-faber-medium",
    "pt_BR-jeff-medium",
    "pt_PT-tugao-medium",
    "ro_RO-mihai-medium",
    "ru_RU-denis-medium",
    "ru_RU-dmitri-medium",
    "sk_SK-lili-medium",
    "sl_SI-artur-medium",
    "tr_TR-fahrettin-medium",
    "tr_TR-fettah-medium",
]
ROOT = sys.argv[1] if len(sys.argv) > 1 else "."


def sentences():
    with open("speech/es_419/train.tsv", encoding="utf8") as f:
        return [row[2].split() for row in csv.reader(f, delimiter="\t", quoting=csv.QUOTE_NONE)]


def text(kind, r, real):
    if kind == "wake":
        return r.choice(WAKE)
    if kind == "order":
        return r.choice(CALL) + (r.choice(ORDERS) if r.random() < 0.6 else " ".join(r.choice(real)[: r.randint(2, 6)]))
    if kind == "alike":
        return r.choice(ALIKE)
    t = r.choice(real)
    i = r.randrange(max(1, len(t) - 8))
    return " ".join(t[i : i + r.randint(3, 8)])


def trimmed(x, rate):
    x = np.asarray(x, np.float32).squeeze()
    if rate != 16000:
        g = gcd(rate, 16000)
        x = resample_poly(x, 16000 // g, rate // g)
    top = np.abs(x).max() + 1e-6
    loud = np.where(np.abs(x) > top * 0.02)[0]
    if len(loud):
        x = x[max(0, loud[0] - 320) : loud[-1] + 640]
    return (x / top * 20000).astype(np.int16)


_real = []


# Few at a time: each takes a hundred megabytes, and each process has its own.
@lru_cache(3)
def piper(name):
    import onnxruntime as ort
    from piper import PiperVoice

    path = glob.glob(f"{ROOT}/vits-piper-{name}/*.onnx")[0]
    one = ort.SessionOptions()
    one.intra_op_num_threads = one.inter_op_num_threads = 1
    voice = PiperVoice.load(path)
    voice.session = ort.InferenceSession(path, one, providers=["CPUExecutionProvider"])
    return voice


_sounds = {}


def sounds_of(name):
    """The sounds a voice was taught, seen in how it reads: its table has others that it cannot say."""
    if name not in _sounds:
        script = {"ru": CYRILLIC, "el": GREEK}.get(name[:2])
        read = [" ".join(words).lower() for words in _real[:400]]
        read = [t.translate(script) if script else t for t in read]
        said = [p for t in read for s in piper(name).phonemize(t) for p in s]
        _sounds[name] = {p for p in set(said) if said.count(p) > 5}
    return _sounds[name]


def by_piper(name, who, kind, r, words):
    voice = piper(name)
    sounds = [p for s in (voice if name[:2] == "es" else piper("es_MX-ald-medium")).phonemize(words) for p in s]
    if name[:2] != "es":
        known, other = sounds_of(name), r.random() < 0.25
        near = {}
        for p in set(sounds):
            can = [q for q in NEAR.get(p, p) if q in known] or ([p] if p in " ,.?!¡¿ˈˌ:;-" else [])
            near[p] = (r.choice(can) if other else can[0]) if can else ""
        sounds = [c for p in sounds for c in near[p]]
    ids = voice.config.phoneme_id_map
    said = [*ids["^"], 0, *(i for p in sounds if p in ids for i in (*ids[p], 0)), *ids["$"]]
    put = {
        "input": np.array([said], np.int64),
        "input_lengths": np.array([len(said)], np.int64),
        "scales": np.array([r.uniform(0.35, 0.85), r.uniform(0.75, 1.35), r.uniform(0.3, 0.95)], np.float32),
    }
    if voice.config.num_speakers > 1:
        put["sid"] = np.array([who], np.int64)
    return trimmed(voice.session.run(None, put)[0], voice.config.sample_rate)


@lru_cache(1)
def sherpa(name):
    import sherpa_onnx as so

    c = so.OfflineTtsConfig()
    at = glob.glob(f"{ROOT}/{name}*")[0]
    if "supertonic" in name:
        m = c.model.supertonic
        for part in ("duration_predictor", "text_encoder", "vector_estimator", "vocoder"):
            setattr(m, part, f"{at}/{part}.int8.onnx")
        m.tts_json, m.unicode_indexer, m.voice_style = (
            f"{at}/{f}" for f in ("tts.json", "unicode_indexer.bin", "voice.bin")
        )
    else:
        c.model.vits.model, c.model.vits.tokens = f"{at}/model.onnx", f"{at}/tokens.txt"
    c.model.num_threads = 1
    return so.OfflineTts(c)


def by_sherpa(name, who, kind, r, words):
    import sherpa_onnx as so

    g = so.GenerationConfig()
    g.sid, g.speed = who, r.uniform(0.8, 1.35)
    if "supertonic" in name:
        g.num_steps, g.extra = 5, {"lang": "es"}
    said = sherpa(name).generate(words, g)
    return trimmed(np.array(said.samples), said.sample_rate)


def one(job):
    name, who, kind, split, seed = job
    r = random.Random(seed)
    if not _real:
        _real.extend(sentences())
    words = text(kind, r, _real)
    said = (by_piper if name[2] == "_" else by_sherpa)(name, who, kind, r, words)
    return kind, split, f"{name}/{who}", words, said


if __name__ == "__main__":
    os.environ["OMP_NUM_THREADS"] = "1"
    jobs = []

    def add(name, who, split, **many):
        for kind, n in many.items():
            jobs.extend((name, who, kind, split, len(jobs) + i) for i in range(n))

    for who in range(904):
        if who < 820:
            add("en_US-libritts_r-medium", who, "train", wake=5, order=3, alike=6, other=2)
        else:
            add("en_US-libritts_r-medium", who, "test", wake=1, order=1, alike=2)
    for who in range(109):
        add("en_GB-vctk-medium", who, "train", wake=8, order=5, alike=10, other=3)
    for other in OTHERS:
        name, _, many = other.partition(":")
        for who in range(int(many or 1)):
            add(name, who, "train", wake=60, order=40, alike=80, other=25)
    for name in ("es_MX-ald-medium", "es_ES-davefx-medium", "es_ES-carlfm-x_low", "es_MX-claude-high"):
        add(name, 0, "train", wake=350, order=250, alike=500, other=300)
    for who in range(5, 10):
        add("sherpa-onnx-supertonic-3", who, "train", wake=110, order=70, alike=130, other=30)
    add("vits-coqui-es-css10", 0, "train", wake=110, order=70, alike=130, other=30)
    for name, who in (("es_ES-sharvard-medium", 0), ("es_ES-sharvard-medium", 1), ("es_ES-miro-high", 0)):
        add(name, who, "test", wake=60, order=60, alike=130)
    for name in ("ca_ES-upc_ona-medium", "ca_ES-upc_pau-x_low"):
        add(name, 0, "test", wake=60, order=60, alike=130)
    for name, who in (*(("sherpa-onnx-supertonic-3", w) for w in range(5)), ("vits-mms-spa", 0)):
        add(name, who, "test", wake=12, order=10, alike=25)
    jobs.sort(key=lambda j: j[0])
    with mp.get_context("spawn").Pool() as pool:
        out = []
        for said in pool.imap_unordered(one, jobs, chunksize=50):
            out.append(said)
            if len(out) % 1000 == 0:
                print(len(out), "of", len(jobs), flush=True)
    with open("voices.pkl", "wb") as f:
        pickle.dump(out, f)
    print(len(out), "clips")
