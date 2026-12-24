package library

import (
	"encoding/json"
	"fmt"
	"testing"
)

func TestLoadSeed(t *testing.T) {
	store, err := LoadSeed()
	if err != nil {
		t.Fatalf("LoadSeed() error = %v", err)
	}

	summaries := store.Summaries()
	if len(summaries) != 48 {
		t.Fatalf("LoadSeed() returned %d lessons, want 48", len(summaries))
	}
	levels := make(map[Level]int)
	dialogues := make(map[Level]int)
	answers := make(map[int]int)
	sentenceCount := 0
	for _, summary := range summaries {
		levels[summary.Level]++
		lesson, _ := store.Lesson(summary.ID)
		if len(lesson.Sentences) != 9 {
			t.Errorf("lesson %q has %d sentences, want 9", lesson.ID, len(lesson.Sentences))
		}
		if lesson.Sentences[0].Speaker != "" {
			dialogues[lesson.Level]++
		}
		if lesson.Question == nil || lesson.Prompt == nil {
			t.Fatalf("lesson %q lacks a question or a prompt", lesson.ID)
		}
		answers[*lesson.Question.Answer]++
		for _, sentence := range lesson.Sentences {
			sentenceCount++
			if sentence.VI == "" {
				t.Errorf("sentence %q has empty vi", sentence.ID)
			}
			if sentence.VIStatus != VIStatusDraft {
				t.Errorf("sentence %q has viStatus %q, want %q", sentence.ID, sentence.VIStatus, VIStatusDraft)
			}
		}
	}
	if sentenceCount < 432 {
		t.Errorf("seed has %d sentences, want at least 432", sentenceCount)
	}
	for answer := range 3 {
		if answers[answer] < 10 {
			t.Errorf("choice %d is the answer to %d questions, want at least 10", answer, answers[answer])
		}
	}
	for level, want := range map[Level]int{LevelA1: 12, LevelA2: 13, LevelB1: 12, LevelB2: 11} {
		if dialogues[level] != 2 {
			t.Errorf("seed has %d dialogues at level %q, want 2", dialogues[level], level)
		}
		if levels[level] != want {
			t.Errorf("seed has %d lessons at level %q, want %d", levels[level], level, want)
		}
	}
}

func TestNewStoreValidation(t *testing.T) {
	validLesson := Lesson{
		ID:        "lesson-1",
		Title:     "A Lesson",
		Level:     LevelA2,
		TargetWPM: 90,
		Sentences: []Sentence{{ID: "sentence-1", Text: "A useful sentence.", VI: "Một câu hữu ích.", VIStatus: VIStatusDraft}},
	}

	tests := []struct {
		name    string
		lessons []Lesson
		wantErr bool
	}{
		{
			name:    "valid",
			lessons: []Lesson{validLesson},
		},
		{
			name: "duplicate lesson id",
			lessons: []Lesson{
				validLesson,
				validLesson,
			},
			wantErr: true,
		},
		{
			name: "duplicate sentence id",
			lessons: []Lesson{{
				ID:        validLesson.ID,
				Title:     validLesson.Title,
				Level:     validLesson.Level,
				TargetWPM: validLesson.TargetWPM,
				Sentences: []Sentence{
					{ID: "same", Text: "First sentence.", VI: "Câu thứ nhất.", VIStatus: VIStatusDraft},
					{ID: "same", Text: "Second sentence.", VI: "Câu thứ hai.", VIStatus: VIStatusDraft},
				},
			}},
			wantErr: true,
		},
		{
			name: "empty text",
			lessons: []Lesson{{
				ID:        validLesson.ID,
				Title:     validLesson.Title,
				Level:     validLesson.Level,
				TargetWPM: validLesson.TargetWPM,
				Sentences: []Sentence{{ID: "sentence-1", VI: "Một câu hữu ích.", VIStatus: VIStatusDraft}},
			}},
			wantErr: true,
		},
		{
			name: "empty vi",
			lessons: []Lesson{{
				ID:        validLesson.ID,
				Title:     validLesson.Title,
				Level:     validLesson.Level,
				TargetWPM: validLesson.TargetWPM,
				Sentences: []Sentence{{ID: "sentence-1", Text: "A useful sentence.", VIStatus: VIStatusDraft}},
			}},
			wantErr: true,
		},
		{
			name: "missing viStatus",
			lessons: []Lesson{{
				ID:        validLesson.ID,
				Title:     validLesson.Title,
				Level:     validLesson.Level,
				TargetWPM: validLesson.TargetWPM,
				Sentences: []Sentence{{ID: "sentence-1", Text: "A useful sentence.", VI: "Một câu hữu ích."}},
			}},
			wantErr: true,
		},
		{
			name: "unknown viStatus",
			lessons: []Lesson{{
				ID:        validLesson.ID,
				Title:     validLesson.Title,
				Level:     validLesson.Level,
				TargetWPM: validLesson.TargetWPM,
				Sentences: []Sentence{{ID: "sentence-1", Text: "A useful sentence.", VI: "Một câu hữu ích.", VIStatus: VIStatusDraft + "x"}},
			}},
			wantErr: true,
		},
		{
			name: "checked viStatus",
			lessons: []Lesson{{
				ID:        validLesson.ID,
				Title:     validLesson.Title,
				Level:     validLesson.Level,
				TargetWPM: validLesson.TargetWPM,
				Sentences: []Sentence{{ID: "sentence-1", Text: "A useful sentence.", VI: "Một câu hữu ích.", VIStatus: VIStatusChecked}},
			}},
		},
		{
			name: "A1 level",
			lessons: []Lesson{{
				ID:        validLesson.ID,
				Title:     validLesson.Title,
				Level:     LevelA1,
				TargetWPM: 80,
				Sentences: validLesson.Sentences,
			}},
		},
		{
			name: "bad level",
			lessons: []Lesson{{
				ID:        validLesson.ID,
				Title:     validLesson.Title,
				Level:     Level("C1"),
				TargetWPM: validLesson.TargetWPM,
				Sentences: validLesson.Sentences,
			}},
			wantErr: true,
		},
		{
			name: "non-positive target wpm",
			lessons: []Lesson{{
				ID:        validLesson.ID,
				Title:     validLesson.Title,
				Level:     validLesson.Level,
				TargetWPM: 0,
				Sentences: validLesson.Sentences,
			}},
			wantErr: true,
		},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			store, err := NewStore(test.lessons)
			if test.wantErr {
				if err == nil {
					t.Fatal("NewStore() error = nil, want validation error")
				}
				return
			}
			if err != nil {
				t.Fatalf("NewStore() error = %v", err)
			}
			if store == nil {
				t.Fatal("NewStore() returned nil store")
			}
		})
	}
}

func TestNewStoreDialogueQuestionAndPrompt(t *testing.T) {
	question := func(change func(*Question)) Lesson {
		q := Question{Text: "Where is she?", VI: "Cô ấy ở đâu?", Choices: []string{"At home", "At work", "At school"}, Answer: new(2)}
		change(&q)
		return Lesson{Question: &q}
	}
	speakers := func(speakers ...Speaker) Lesson {
		var lesson Lesson
		for i, speaker := range speakers {
			lesson.Sentences = append(lesson.Sentences, Sentence{ID: fmt.Sprint(i), Text: "Hello.", VI: "Xin chào.", VIStatus: VIStatusDraft, Speaker: speaker})
		}
		return lesson
	}

	tests := []struct {
		name    string
		lesson  Lesson
		wantErr bool
	}{
		{name: "none of them", lesson: Lesson{}},
		{name: "dialogue", lesson: speakers(SpeakerA, SpeakerB)},
		{name: "unknown speaker", lesson: speakers(SpeakerA, "C"), wantErr: true},
		{name: "speaker on some sentences", lesson: speakers(SpeakerA, SpeakerB, ""), wantErr: true},
		{name: "question", lesson: question(func(*Question) {})},
		{name: "question without text", lesson: question(func(q *Question) { q.Text = "" }), wantErr: true},
		{name: "question without vi", lesson: question(func(q *Question) { q.VI = "" }), wantErr: true},
		{name: "two choices", lesson: question(func(q *Question) { q.Choices, q.Answer = q.Choices[:2], new(0) }), wantErr: true},
		{name: "four choices", lesson: question(func(q *Question) { q.Choices = append(q.Choices, "At a shop") }), wantErr: true},
		{name: "empty choice", lesson: question(func(q *Question) { q.Choices[1] = "" }), wantErr: true},
		{name: "duplicate choice", lesson: question(func(q *Question) { q.Choices[1] = q.Choices[0] }), wantErr: true},
		{name: "answer below range", lesson: question(func(q *Question) { q.Answer = new(-1) }), wantErr: true},
		{name: "no answer", lesson: question(func(q *Question) {
			*q = Question{}
			if err := json.Unmarshal([]byte(`{"text":"Where is she?","vi":"Cô ấy ở đâu?","choices":["At home","At work","At school"]}`), q); err != nil {
				t.Fatal(err)
			}
		}), wantErr: true},
		{name: "answer above range", lesson: question(func(q *Question) { q.Answer = new(3) }), wantErr: true},
		{name: "prompt", lesson: Lesson{Prompt: &Prompt{Text: "Where do you live?", VI: "Bạn sống ở đâu?"}}},
		{name: "prompt without text", lesson: Lesson{Prompt: &Prompt{VI: "Bạn sống ở đâu?"}}, wantErr: true},
		{name: "prompt without vi", lesson: Lesson{Prompt: &Prompt{Text: "Where do you live?"}}, wantErr: true},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			lesson := test.lesson
			lesson.ID, lesson.Title, lesson.Level, lesson.TargetWPM = "lesson-1", "A Lesson", LevelA1, 80
			if _, err := NewStore([]Lesson{lesson}); (err != nil) != test.wantErr {
				t.Fatalf("NewStore() error = %v, want error %v", err, test.wantErr)
			}
		})
	}
}

func TestStoreSummariesAndLesson(t *testing.T) {
	lesson := Lesson{
		ID:        "lesson-1",
		Title:     "A Lesson",
		Level:     LevelB1,
		TargetWPM: 110,
		Sentences: []Sentence{{ID: "sentence-1", Text: "A useful sentence.", VI: "Một câu hữu ích.", VIStatus: VIStatusDraft, Notes: "practice"}},
	}
	store, err := NewStore([]Lesson{lesson})
	if err != nil {
		t.Fatalf("NewStore() error = %v", err)
	}

	summaries := store.Summaries()
	if len(summaries) != 1 || summaries[0] != (Summary{
		ID:            lesson.ID,
		Title:         lesson.Title,
		Level:         lesson.Level,
		SentenceCount: 1,
		TargetWPM:     lesson.TargetWPM,
	}) {
		t.Fatalf("Summaries() = %#v, want summary for %#v", summaries, lesson)
	}

	got, ok := store.Lesson(lesson.ID)
	if !ok || got.ID != lesson.ID || len(got.Sentences) != 1 || got.Sentences[0] != lesson.Sentences[0] {
		t.Fatalf("Lesson(%q) = %#v, %v; want %#v, true", lesson.ID, got, ok, lesson)
	}
	got.Sentences[0].Text = "changed"
	if again, _ := store.Lesson(lesson.ID); again.Sentences[0] != lesson.Sentences[0] {
		t.Fatalf("Lesson(%q) after mutating a returned lesson = %#v, want %#v", lesson.ID, again.Sentences[0], lesson.Sentences[0])
	}
	if _, ok := store.Lesson("missing"); ok {
		t.Fatal(`Lesson("missing") found a lesson`)
	}
}
