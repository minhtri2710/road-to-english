package library

import (
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
)

// Level is the CEFR level assigned to a lesson.
type Level string

const (
	LevelA1 Level = "A1"
	LevelA2 Level = "A2"
	LevelB1 Level = "B1"
	LevelB2 Level = "B2"
)

// VIStatus records whether a sentence's Vietnamese has had a native check.
type VIStatus string

const (
	VIStatusDraft   VIStatus = "draft"
	VIStatusChecked VIStatus = "checked"
)

// Speaker is the voice that says a sentence in a dialogue lesson.
type Speaker string

const (
	SpeakerA Speaker = "A"
	SpeakerB Speaker = "B"
)

type Sentence struct {
	ID       string   `json:"id"`
	Text     string   `json:"text"`
	VI       string   `json:"vi"`
	VIStatus VIStatus `json:"viStatus"`
	Speaker  Speaker  `json:"speaker,omitempty"`
	Notes    string   `json:"notes,omitempty"`
}

// Question checks the gist of a whole lesson. Answer is the index of the right choice, a pointer so
// that a missing one is not read as 0.
type Question struct {
	Text    string   `json:"text"`
	VI      string   `json:"vi"`
	Choices []string `json:"choices"`
	Answer  *int     `json:"answer"`
}

// Prompt is an open question about the learner's own life.
type Prompt struct {
	Text string `json:"text"`
	VI   string `json:"vi"`
}

type Lesson struct {
	ID        string     `json:"id"`
	Title     string     `json:"title"`
	Level     Level      `json:"level"`
	TargetWPM int        `json:"targetWpm"`
	Sentences []Sentence `json:"sentences"`
	Question  *Question  `json:"question,omitempty"`
	Prompt    *Prompt    `json:"prompt,omitempty"`
}

type Summary struct {
	ID            string `json:"id"`
	Title         string `json:"title"`
	Level         Level  `json:"level"`
	SentenceCount int    `json:"sentenceCount"`
	TargetWPM     int    `json:"targetWpm"`
}

type Store struct {
	lessonsByID map[string]Lesson
	lessons     []Lesson
}

//go:embed seed.json
var seedJSON []byte

func LoadSeed() (*Store, error) {
	var lessons []Lesson
	if err := json.Unmarshal(seedJSON, &lessons); err != nil {
		return nil, fmt.Errorf("decode seed: %w", err)
	}
	return NewStore(lessons)
}

func NewStore(lessons []Lesson) (*Store, error) {
	if len(lessons) == 0 {
		return nil, fmt.Errorf("library must contain at least one lesson")
	}

	store := &Store{
		lessonsByID: make(map[string]Lesson, len(lessons)),
		lessons:     make([]Lesson, 0, len(lessons)),
	}
	for lessonIndex, lesson := range lessons {
		if lesson.ID == "" {
			return nil, fmt.Errorf("lesson %d has an empty id", lessonIndex)
		}
		if lesson.Title == "" {
			return nil, fmt.Errorf("lesson %q has an empty title", lesson.ID)
		}
		if _, exists := store.lessonsByID[lesson.ID]; exists {
			return nil, fmt.Errorf("duplicate lesson id %q", lesson.ID)
		}
		if !validLevel(lesson.Level) {
			return nil, fmt.Errorf("lesson %q has invalid level %q", lesson.ID, lesson.Level)
		}
		if lesson.TargetWPM <= 0 {
			return nil, fmt.Errorf("lesson %q has non-positive targetWpm", lesson.ID)
		}

		if err := validateQuestion(lesson.Question); err != nil {
			return nil, fmt.Errorf("lesson %q question %w", lesson.ID, err)
		}
		if lesson.Prompt != nil && (lesson.Prompt.Text == "" || lesson.Prompt.VI == "") {
			return nil, fmt.Errorf("lesson %q prompt has empty text or vi", lesson.ID)
		}

		speakers := make(map[Speaker]struct{})
		sentenceIDs := make(map[string]struct{}, len(lesson.Sentences))
		for sentenceIndex, sentence := range lesson.Sentences {
			if sentence.ID == "" {
				return nil, fmt.Errorf("lesson %q sentence %d has an empty id", lesson.ID, sentenceIndex)
			}
			if sentence.Text == "" {
				return nil, fmt.Errorf("lesson %q sentence %q has empty text", lesson.ID, sentence.ID)
			}
			if sentence.VI == "" {
				return nil, fmt.Errorf("lesson %q sentence %q has empty vi", lesson.ID, sentence.ID)
			}
			if sentence.VIStatus != VIStatusDraft && sentence.VIStatus != VIStatusChecked {
				return nil, fmt.Errorf("lesson %q sentence %q has invalid viStatus %q", lesson.ID, sentence.ID, sentence.VIStatus)
			}
			if sentence.Speaker != "" && sentence.Speaker != SpeakerA && sentence.Speaker != SpeakerB {
				return nil, fmt.Errorf("lesson %q sentence %q has invalid speaker %q", lesson.ID, sentence.ID, sentence.Speaker)
			}
			speakers[sentence.Speaker] = struct{}{}
			if _, exists := sentenceIDs[sentence.ID]; exists {
				return nil, fmt.Errorf("lesson %q has duplicate sentence id %q", lesson.ID, sentence.ID)
			}
			sentenceIDs[sentence.ID] = struct{}{}
		}
		if _, unnamed := speakers[""]; unnamed && len(speakers) > 1 {
			return nil, fmt.Errorf("lesson %q names a speaker for only some sentences", lesson.ID)
		}

		lesson.Sentences = append([]Sentence(nil), lesson.Sentences...)
		store.lessons = append(store.lessons, lesson)
		store.lessonsByID[lesson.ID] = lesson
	}

	return store, nil
}

func (s *Store) Summaries() []Summary {
	summaries := make([]Summary, 0, len(s.lessons))
	for _, lesson := range s.lessons {
		summaries = append(summaries, Summary{
			ID:            lesson.ID,
			Title:         lesson.Title,
			Level:         lesson.Level,
			SentenceCount: len(lesson.Sentences),
			TargetWPM:     lesson.TargetWPM,
		})
	}
	return summaries
}

func (s *Store) Lesson(id string) (Lesson, bool) {
	lesson, ok := s.lessonsByID[id]
	lesson.Sentences = append([]Sentence(nil), lesson.Sentences...)
	return lesson, ok
}

func validateQuestion(question *Question) error {
	if question == nil {
		return nil
	}
	if question.Text == "" || question.VI == "" {
		return errors.New("has empty text or vi")
	}
	if len(question.Choices) != 3 {
		return fmt.Errorf("has %d choices, want 3", len(question.Choices))
	}
	seen := make(map[string]struct{}, len(question.Choices))
	for _, choice := range question.Choices {
		if choice == "" {
			return errors.New("has an empty choice")
		}
		if _, exists := seen[choice]; exists {
			return fmt.Errorf("has duplicate choice %q", choice)
		}
		seen[choice] = struct{}{}
	}
	if question.Answer == nil {
		return errors.New("has no answer")
	}
	if *question.Answer < 0 || *question.Answer >= len(question.Choices) {
		return fmt.Errorf("has answer %d outside its choices", *question.Answer)
	}
	return nil
}

func validLevel(level Level) bool {
	switch level {
	case LevelA1, LevelA2, LevelB1, LevelB2:
		return true
	default:
		return false
	}
}
