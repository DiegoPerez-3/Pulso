use std::f32::consts::PI;
use std::sync::Arc;

use rustfft::{num_complex::Complex, Fft, FftPlanner};

pub const TARGET_SAMPLE_RATE: u32 = 16_000;
const FFT_SIZE: usize = 512;
pub const SPECTRUM_BUCKETS: usize = 16;

/// Causal stateful mono downsampler/resampler targeting 16 kHz.
pub struct Resampler16k {
    src_rate: u32,
    channels: usize,
    pos: f64,
    prev_tail: Vec<f32>,
    fir: Vec<f32>,
}

impl Resampler16k {
    pub fn new(src_rate: u32, channels: u16) -> Self {
        let ch = channels.max(1) as usize;
        let fir = if src_rate > TARGET_SAMPLE_RATE {
            design_lowpass_fir(src_rate as f32, 7_400.0, 15)
        } else {
            vec![1.0]
        };
        Self {
            src_rate: src_rate.max(8_000),
            channels: ch,
            pos: 0.0,
            prev_tail: Vec::new(),
            fir,
        }
    }

    pub fn push(&mut self, interleaved: &[f32]) -> Vec<f32> {
        if interleaved.is_empty() {
            return Vec::new();
        }
        let frames = interleaved.len() / self.channels;
        if frames == 0 {
            return Vec::new();
        }
        let mut mono = Vec::with_capacity(frames);
        if self.channels == 1 {
            mono.extend_from_slice(&interleaved[..frames]);
        } else {
            let inv = 1.0 / self.channels as f32;
            for f in 0..frames {
                let base = f * self.channels;
                let mut sum = 0.0f32;
                for c in 0..self.channels {
                    sum += interleaved[base + c];
                }
                mono.push(sum * inv);
            }
        }

        if self.src_rate == TARGET_SAMPLE_RATE {
            return mono;
        }

        let mut work = Vec::with_capacity(self.prev_tail.len() + mono.len());
        work.extend_from_slice(&self.prev_tail);
        work.extend_from_slice(&mono);

        let prefix_len = self.prev_tail.len();
        let filtered = apply_causal_fir(&work, &self.fir, prefix_len);

        let step = self.src_rate as f64 / TARGET_SAMPLE_RATE as f64;
        let mut out = Vec::with_capacity(((filtered.len() as f64 / step) as usize) + 2);
        let available = filtered.len();
        if available >= 2 {
            while self.pos + 1.0 < available as f64 {
                let idx = self.pos.floor() as usize;
                let frac = (self.pos - idx as f64) as f32;
                let a = filtered[idx];
                let b = filtered[idx + 1];
                out.push(a + (b - a) * frac);
                self.pos += step;
            }
            self.pos -= available as f64;
        } else {
            self.pos = (self.pos - available as f64).max(0.0);
        }

        let keep = (self.fir.len() + 2).min(work.len());
        self.prev_tail.clear();
        self.prev_tail.extend_from_slice(&work[work.len() - keep..]);
        out
    }
}

fn design_lowpass_fir(sample_rate: f32, cutoff_hz: f32, taps: usize) -> Vec<f32> {
    let mid = (taps - 1) as f32 / 2.0;
    let fc = (cutoff_hz / sample_rate).clamp(0.05, 0.48);
    let mut coeffs = Vec::with_capacity(taps);
    let mut sum = 0.0f32;
    for i in 0..taps {
        let n = i as f32 - mid;
        let sinc = if n.abs() < 1e-6 {
            2.0 * fc
        } else {
            (2.0 * PI * fc * n).sin() / (PI * n)
        };
        let hamming = 0.54 - 0.46 * (2.0 * PI * i as f32 / (taps - 1) as f32).cos();
        let v = sinc * hamming;
        coeffs.push(v);
        sum += v;
    }
    if sum.abs() > 1e-6 {
        for c in &mut coeffs {
            *c /= sum;
        }
    }
    coeffs
}

fn apply_causal_fir(signal: &[f32], fir: &[f32], start_at: usize) -> Vec<f32> {
    let mut out = Vec::with_capacity(signal.len().saturating_sub(start_at));
    for n in start_at..signal.len() {
        let mut acc = 0.0f32;
        for (k, &h) in fir.iter().enumerate() {
            let idx = n.saturating_sub(k);
            acc += h * signal[idx];
        }
        out.push(acc);
    }
    out
}

pub struct SpectrumAnalyzer {
    fft: Arc<dyn Fft<f32>>,
    window: Vec<f32>,
    ring: Vec<f32>,
    buf: Vec<Complex<f32>>,
}

impl SpectrumAnalyzer {
    pub fn new() -> Self {
        let mut planner = FftPlanner::<f32>::new();
        let fft = planner.plan_fft_forward(FFT_SIZE);
        let window = (0..FFT_SIZE)
            .map(|i| 0.5 * (1.0 - (2.0 * PI * i as f32 / (FFT_SIZE - 1) as f32).cos()))
            .collect();
        Self {
            fft,
            window,
            ring: Vec::with_capacity(FFT_SIZE * 2),
            buf: vec![Complex::new(0.0, 0.0); FFT_SIZE],
        }
    }

    pub fn push(&mut self, samples_16k: &[f32]) -> Option<[f32; SPECTRUM_BUCKETS]> {
        self.ring.extend_from_slice(samples_16k);
        if self.ring.len() < FFT_SIZE {
            return None;
        }
        let start = self.ring.len() - FFT_SIZE;
        for i in 0..FFT_SIZE {
            self.buf[i] = Complex::new(self.ring[start + i] * self.window[i], 0.0);
        }
        self.ring.drain(..start);
        self.fft.process(&mut self.buf);

        // 16 kHz / 512 FFT = 31.25 Hz per bin. Focus bins 3..=144 (~94 Hz .. 4.5 kHz).
        let mut buckets = [0.0f32; SPECTRUM_BUCKETS];
        let min_bin = 3usize;
        let max_bin = 144usize;
        for (b, slot) in buckets.iter_mut().enumerate() {
            let t0 = b as f32 / SPECTRUM_BUCKETS as f32;
            let t1 = (b + 1) as f32 / SPECTRUM_BUCKETS as f32;
            let lo = min_bin + ((max_bin - min_bin) as f32 * t0 * t0) as usize;
            let hi = (min_bin + ((max_bin - min_bin) as f32 * t1 * t1).ceil() as usize)
                .max(lo + 1)
                .min(FFT_SIZE / 2);
            let mut sum = 0.0f32;
            for k in lo..hi {
                sum += self.buf[k].norm();
            }
            let avg = sum / (hi - lo) as f32;
            let level = (avg * 0.14).powf(0.62).clamp(0.0, 1.0);
            *slot = level;
        }
        Some(buckets)
    }
}

pub fn pcm_rms(samples: &[f32]) -> f32 {
    if samples.is_empty() {
        return 0.0;
    }
    let sum_sq: f32 = samples.iter().map(|&s| s * s).sum();
    (sum_sq / samples.len() as f32).sqrt()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resamples_48k_stereo_sine_to_16k_mono_length_and_spectrum() {
        let mut resampler = Resampler16k::new(48_000, 2);
        let frames = 4_800; // 100 ms
        let mut stereo = Vec::with_capacity(frames * 2);
        for i in 0..frames {
            let s = (2.0 * PI * 440.0 * (i as f32 / 48_000.0)).sin() * 0.5;
            stereo.push(s);
            stereo.push(s);
        }
        let out = resampler.push(&stereo);
        assert!(
            (1580..=1610).contains(&out.len()),
            "esperaba ~1600 muestras 16kHz, obtuvo {}",
            out.len()
        );
        assert!(pcm_rms(&out) > 0.25);

        let mut analyzer = SpectrumAnalyzer::new();
        let buckets = analyzer.push(&out).expect("FFT debería emitir buckets");
        assert!(buckets.iter().any(|&v| v > 0.25));
    }
}
