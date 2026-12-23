alter table users add column if not exists reset_code text;
alter table users add column if not exists reset_code_expires_at timestamptz;
create index if not exists answers_score_idx on answers(score) where score is null;
create index if not exists attempts_exam_idx on attempts(exam_id, student_id);
create index if not exists lesson_views_idx on lesson_views(student_id, lesson_id);
create index if not exists payments_student_idx on payments(student_id, created_at desc);
create index if not exists parent_reports_student_idx on parent_reports(student_id, created_at desc);
create index if not exists audit_log_created_idx on audit_log(created_at desc);
