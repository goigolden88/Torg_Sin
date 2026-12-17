# Голос за кадром для ролика (scripts/promo/sound.ts): реплики → WAV программой Piper.
# Запуск: python say.py <голос.onnx> <реплики.json> <темп>; реплики — [{"take", "text", "file"}].
# Печатает звуки каждой реплики (ˈ — перед ударным слогом): по ним проверяются ударения.
import json
import sys
import wave

from piper import PiperVoice, SynthesisConfig

model, lines, tempo = sys.argv[1], sys.argv[2], float(sys.argv[3])
voice = PiperVoice.load(model)
config = SynthesisConfig(length_scale=tempo, sentence_silence=0.12)
for line in json.load(open(lines, encoding="utf-8")):
    with wave.open(line["file"], "wb") as out:
        voice.synthesize_wav(line["text"], out, syn_config=config)
    sounds = " | ".join("".join(sentence) for sentence in voice.phonemize(line["text"]))
    print(f"  голос {line['take']}: {line['text']}\n    звуки: {sounds}")
