#[derive(Clone, Debug, PartialEq, Eq)]
pub struct LiveTextSnapshot {
    pub committed: String,
    pub tentative: String,
}

/// Stabilizes full-utterance hypotheses across periodic preview passes so
/// already-confirmed prefix words stay append-only (`committed`) while only
/// the trailing edge updates (`tentative`).
#[derive(Default)]
pub struct StablePrefixTracker {
    committed_words: Vec<String>,
    prev_words: Vec<String>,
}

impl StablePrefixTracker {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn update(&mut self, hypothesis: &str) -> LiveTextSnapshot {
        let current_words: Vec<String> = hypothesis
            .split_whitespace()
            .map(ToString::to_string)
            .collect();

        if current_words.is_empty() {
            return LiveTextSnapshot {
                committed: self.committed_words.join(" "),
                tentative: String::new(),
            };
        }

        // First verify how much of the existing committed prefix still matches cleanly.
        let mut committed_len = self
            .committed_words
            .iter()
            .zip(&current_words)
            .take_while(|(a, b)| words_match(a, b))
            .count();

        if committed_len == self.committed_words.len() && !self.prev_words.is_empty() {
            // Advance committed prefix across words that stabilized between the last pass and now,
            // leaving at least the final word tentative unless many trailing words already agree.
            let common_len = self
                .prev_words
                .iter()
                .zip(&current_words)
                .take_while(|(a, b)| words_match(a, b))
                .count();
            let candidate_len = common_len.saturating_sub(1);
            if candidate_len > committed_len {
                committed_len = candidate_len;
            }
        }

        self.committed_words = current_words[..committed_len].to_vec();
        self.prev_words = current_words.clone();

        LiveTextSnapshot {
            committed: self.committed_words.join(" "),
            tentative: current_words[committed_len..].join(" "),
        }
    }
}

fn words_match(a: &str, b: &str) -> bool {
    a.eq_ignore_ascii_case(b)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn commits_stable_prefix_and_keeps_tail_tentative() {
        let mut tracker = StablePrefixTracker::new();
        let s1 = tracker.update("Hola cómo estás hoy");
        assert_eq!(s1.committed, "");
        assert_eq!(s1.tentative, "Hola cómo estás hoy");

        let s2 = tracker.update("Hola cómo estás trabajando ahora");
        assert_eq!(s2.committed, "Hola cómo");
        assert_eq!(s2.tentative, "estás trabajando ahora");

        let s3 = tracker.update("Hola cómo estás trabajando bien ahora mismo");
        assert_eq!(s3.committed, "Hola cómo estás");
        assert_eq!(s3.tentative, "trabajando bien ahora mismo");
    }
}
