// Локальный оффлайн-шумодав для звонков Catty Messenger (AudioWorklet)
// Работает полностью без CDN и интернета: адаптивный шумовой порог + мягкий спектрально-временной гейт + лимитер

class CattyNoiseSuppressorProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const opts = (options && options.processorOptions) || {};
    this.enabled = typeof opts.enabled === 'boolean' ? opts.enabled : true;
    this.aggressiveness = (typeof opts.aggressiveness === 'number' && isFinite(opts.aggressiveness))
      ? Math.max(0.3, Math.min(2.0, opts.aggressiveness))
      : 1.0; // 1.0 = стандартный баланс, 1.35 = усиленный
    this.noiseFloor = 0.0025;
    this.gain = 1.0;
    this.speechHoldFrames = 0;
    this.meterFrames = 0;
    this.peakRms = 0;

    this.port.onmessage = (ev) => {
      const d = ev.data || {};
      if (typeof d.enabled === 'boolean') this.enabled = d.enabled;
      if (typeof d.aggressiveness === 'number' && isFinite(d.aggressiveness)) {
        this.aggressiveness = Math.max(0.3, Math.min(2.0, d.aggressiveness));
      }
    };
  }

  process(inputs, outputs) {
    const input = inputs[0];
    const output = outputs[0];
    if (!input || !input.length || !output || !output.length) return true;

    const chIn = input[0];
    const n = chIn.length;

    // 1. Вычисляем RMS текущего фрейма по всем каналам (128 сэмплов ~ 2.6 мс на 48 кГц)
    let sumSq = 0;
    const chCount = input.length;
    for (let c = 0; c < chCount; c++) {
      const buf = input[c];
      for (let i = 0; i < n; i++) {
        const s = buf[i];
        sumSq += s * s;
      }
    }
    const rms = Math.sqrt(sumSq / Math.max(1, n * chCount));
    if (rms > this.peakRms) this.peakRms = rms;

    // 2. Если шумодав отключён — пропускаем напрямую с мягким лимитером
    let targetGain = 1.0;
    if (this.enabled) {
      const threshold = Math.max(0.0018, this.noiseFloor * (2.3 * this.aggressiveness));
      const isSpeech = rms > threshold;

      if (isSpeech) {
        this.speechHoldFrames = 28; // ~75 мс удержания после окончания слога (без обрыва окончаний)
        // Во время пауз между словами шум оценивается, во время речи — очень медленно адаптируем вверх при смене фона
        if (rms < this.noiseFloor * 4) {
          this.noiseFloor = this.noiseFloor * 0.9995 + rms * 0.0005;
        }
        targetGain = 1.0;
      } else {
        if (this.speechHoldFrames > 0) {
          this.speechHoldFrames--;
          targetGain = 0.85;
        } else {
          // Адаптация к текущему фоновому шуму
          const rate = rms < this.noiseFloor ? 0.04 : 0.008;
          this.noiseFloor = this.noiseFloor * (1 - rate) + rms * rate;
          this.noiseFloor = Math.max(0.0006, Math.min(0.035, this.noiseFloor));
          // Плавная степень подавления в зависимости от отношения сигнал/порог
          const ratio = Math.min(1, rms / Math.max(1e-5, threshold));
          targetGain = 0.06 + 0.94 * (ratio * ratio * ratio);
        }
      }
    }

    // 3. Плавная интерполяция усиления внутри фрейма для отсутствия щелчков
    const stepCoeff = targetGain > this.gain ? 0.22 : 0.045;
    for (let i = 0; i < n; i++) {
      this.gain += (targetGain - this.gain) * stepCoeff;
      for (let c = 0; c < output.length; c++) {
        const src = input[c] || chIn;
        let sample = src[i] * this.gain;
        // Непрерывный мягкий ограничитель пиков без скачка на пороге
        const abs = Math.abs(sample);
        if (abs > 0.85) {
          sample = Math.sign(sample) * (0.85 + 0.15 * Math.tanh((abs - 0.85) / 0.15));
        }
        output[c][i] = sample;
      }
    }

    // 4. Отправка уровня микрофона для VU-метра (~20 раз в секунду)
    this.meterFrames++;
    if (this.meterFrames >= 18) {
      this.meterFrames = 0;
      this.port.postMessage({
        type: 'meter',
        rms: this.peakRms,
        noiseFloor: this.noiseFloor,
        gateGain: this.gain,
      });
      this.peakRms = 0;
    }

    return true;
  }
}

registerProcessor('catty-noise-suppressor', CattyNoiseSuppressorProcessor);
