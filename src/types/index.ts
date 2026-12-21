export interface Profile {
  id: string;
  email?: string;
  full_name?: string;
  grade?: number;
  age?: number;
  education_level?: string;
  course_year?: number;
  interests: string[];
  goals: string[];
  country?: string;
  country_of_residence?: string;
  citizenship?: string;
  languages?: string[];
  language: string;
  is_admin?: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface ApplicationTrackerEntry {
  id: string;
  user_id: string;
  opportunity_id: string;
  status: 'interested' | 'planning' | 'applied' | 'accepted' | 'rejected';
  notes?: string;
  created_at: string;
  updated_at: string;
}

export interface OpportunitySourceRecord {
  id: string;
  source_key: string;
  name: string;
  url: string;
  kind: 'rss' | 'html' | 'wp' | 'telegram' | 'api';
  language: 'en' | 'ru' | 'kz';
  category_hint?: string;
  max_items: number;
  min_link_text?: number;
  enabled: boolean;
  last_run_at?: string;
  last_status?: 'ok' | 'error' | 'empty';
  last_error?: string;
  items_found?: number;
  items_published?: number;
  note?: string;
  created_at: string;
  updated_at: string;
}

export interface AppNotification {
  id: string;
  user_id: string;
  opportunity_id?: string;
  type: 'deadline_reminder' | 'status_change' | 'new_match';
  title: string;
  body?: string;
  link?: string;
  is_read: boolean;
  created_at: string;
  opportunity_title?: string;
  deadline?: string;
}

export interface DiscoveryRunRecord {
  id: string;
  started_at: string;
  finished_at?: string;
  trigger: 'manual' | 'cron';
  sources_used: string[];
  collected: number;
  classified: number;
  rejected: number;
  added: number;
  skipped: number;
  expired: number;
  offTarget: number;
  errors?: string;
  report?: Record<string, unknown>;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  description?: string;
  color: string;
  created_at: string;
}

export type OpportunityType = 'olympiad' | 'hackathon' | 'scholarship' | 'program' | 'course' | 'contest' | 'other';
export type CostType = 'free' | 'paid' | 'partial' | 'unknown';

export interface Opportunity {
  id: string;
  title: string;
  description: string;
  category_id?: string;
  category: string;
  format: 'online' | 'offline' | 'hybrid';
  grade_min?: number | null;
  grade_max?: number | null;
  deadline?: string | null;
  requirements: string[];
  benefits: string[];
  link?: string;
  source_url?: string | null;
  image_url?: string | null;
  is_featured: boolean;
  created_at: string;
  updated_at?: string;
  // Extended discovery/pipeline fields (all optional — старые записи их не имеют)
  opportunity_type?: OpportunityType;
  organizer?: string | null;
  country?: string | null;
  age_min?: number | null;
  age_max?: number | null;
  cost_type?: CostType;
  citizenship?: string[];
  allowed_countries?: string[];
  international?: boolean;
  documents?: string[];
  tags?: string[];
  language?: string;
  confidence?: number | null;
  raw_excerpt?: string | null;
  title_en?: string | null;
  title_ru?: string | null;
  title_kz?: string | null;
  description_en?: string | null;
  description_ru?: string | null;
  description_kz?: string | null;
  translation_status?: string;
  last_checked_at?: string | null;
  status?: string;
  source?: string;
}

export interface Course {
  id: string;
  title: string;
  description: string;
  category: string;
  level: 'beginner' | 'intermediate' | 'advanced';
  duration_hours?: number;
  image_url?: string;
  is_published: boolean;
  created_at: string;
  updated_at: string;
  lessons?: Lesson[];
  enrollment?: Enrollment;
}

export interface Lesson {
  id: string;
  course_id: string;
  title: string;
  description?: string;
  video_url?: string;
  video_type: 'youtube' | 'vimeo' | 'custom';
  order_index: number;
  duration_minutes?: number;
  quiz_questions: QuizQuestion[];
  materials: string[];
  is_published: boolean;
  created_at: string;
  progress?: LessonProgress;
}

export interface QuizQuestion {
  question: string;
  options: string[];
  correct: number;
}

export interface Enrollment {
  id: string;
  user_id: string;
  course_id: string;
  status: 'active' | 'completed' | 'dropped';
  progress_percent: number;
  started_at: string;
  completed_at?: string;
}

export interface LessonProgress {
  id: string;
  user_id: string;
  lesson_id: string;
  is_completed: boolean;
  is_video_watched: boolean;
  quiz_score?: number;
  completed_at?: string;
}

export interface SavedOpportunity {
  id: string;
  user_id: string;
  opportunity_id: string;
  created_at: string;
  opportunity?: Opportunity;
}

export interface Achievement {
  id: string;
  name: string;
  description: string;
  icon: string;
  condition_type: string;
  condition_value: number;
  created_at: string;
}

export interface UserAchievement {
  id: string;
  user_id: string;
  achievement_id: string;
  earned_at: string;
  achievement?: Achievement;
}

export interface Certificate {
  id: string;
  user_id: string;
  course_id: string;
  certificate_number: string;
  issued_at: string;
  course?: Course;
}

export interface RoadmapStage {
  grade: number;
  title: string;
  description: string;
  recommendedCourses: Course[];
  recommendedOpportunities: Opportunity[];
  milestones: string[];
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
}

export interface AIRecommendation {
  type: 'course' | 'opportunity';
  item: Course | Opportunity;
  reason: string;
  confidence: number;
}
