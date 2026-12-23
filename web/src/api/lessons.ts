import { tr } from "../i18n";
import { ApiError, request } from "./client";

export type Level = "A1" | "A2" | "B1" | "B2";

export interface Sentence {
  id: string;
  text: string;
  vi: string;
  notes?: string;
  speaker?: "A" | "B";
  cue?: Cue;
}

// Seconds into the lesson video; a null end plays to the end of the video.
export interface Cue {
  start: number;
  end: number | null;
}

export interface Question {
  text: string;
  vi: string;
  choices: [string, string, string];
  answer: 0 | 1 | 2;
}

export interface Prompt {
  text: string;
  vi: string;
}

export interface LessonSummary {
  id: string;
  title: string;
  level: Level;
  sentenceCount: number;
  targetWpm: number;
}

export interface Lesson {
  id: string;
  title: string;
  level: Level;
  targetWpm: number;
  sentences: Sentence[];
  question?: Question;
  prompt?: Prompt;
  videoId?: string;
}

export class NotFoundError extends ApiError {
  constructor() {
    super(404, null);
    this.name = "NotFoundError";
    this.message = tr("Lesson not found");
  }
}

async function requestLesson<T>(path: string): Promise<T> {
  try {
    return await request<T>(path);
  } catch (error) {
    throw error instanceof ApiError && error.status === 404 ? new NotFoundError() : error;
  }
}

export function fetchLessons(): Promise<LessonSummary[]> {
  return requestLesson<LessonSummary[]>("/lessons");
}

export function fetchLesson(id: string): Promise<Lesson> {
  return requestLesson<Lesson>(`/lessons/${encodeURIComponent(id)}`);
}
