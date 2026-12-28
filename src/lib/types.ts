export type SessionStatus = "scheduled" | "live" | "ended";

export type ClassInfo = {
  session_id: string;
  subject: string;
  title: string;
  starts_at: string;
  status: SessionStatus;
  tutor_id: string;
  tutor_name: string;
};

export type SessionRow = {
  id: string;
  subject: string;
  title: string;
  starts_at: string;
  join_code: string;
  status: SessionStatus;
};

export type Participant = {
  id: string;
  name: string;
  joined_at: string;
  is_you: boolean;
};
