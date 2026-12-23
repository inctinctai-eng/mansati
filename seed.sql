-- seed content for grade 3 (demo content, teacher replaces)
with c1 as (
  insert into courses (grade, title, description, kind, price, is_free, access_days, sort)
  values (3, 'الفصل الأول: الكهربية التيارية', 'التيار الكهربي وقانون أوم وقوانين كيرشوف مع ملازم وامتحانات.', 'month', 180, false, 30, 1)
  returning id
), c2 as (
  insert into courses (grade, title, description, kind, price, is_free, access_days, sort)
  values (3, 'الفصل الثاني: التأثير المغناطيسي', 'المجال المغناطيسي وقوانينه وتطبيقاته.', 'month', 200, false, 30, 2)
  returning id
), c3 as (
  insert into courses (grade, title, description, kind, price, is_free, access_days, sort)
  values (3, 'كورس الكهربية الشامل (3 أشهر)', 'كل الحصص والملازم والامتحانات في كورس واحد.', 'course', 450, false, 90, 3)
  returning id
), c4 as (
  insert into courses (grade, title, description, kind, price, is_free, access_days, sort)
  values (3, 'أساسيات الرياضة الفيزيائية والرسوم البيانية', 'حصة مجانية للتجربة قبل الاشتراك.', 'lesson', 0, true, null, 4)
  returning id
), l1 as (
  insert into lessons (course_id, title, sort, video_provider, video_ref, duration_seconds, is_free)
  select id, 'الحصة 1: شدة التيار وفرق الجهد والمقاومة', 1, 'youtube', 'aqz-KE-bpKQ', 2880, false from c1 returning id
), l2 as (
  insert into lessons (course_id, title, sort, video_provider, video_ref, duration_seconds, is_free)
  select id, 'الحصة 2: قانون أوم للدوائر المغلقة', 2, 'youtube', 'aqz-KE-bpKQ', 3250, false from c1 returning id
), l3 as (
  insert into lessons (course_id, title, sort, video_provider, video_ref, duration_seconds, is_free)
  select id, 'الحصة 3: قوانين كيرشوف وحسابات الشبكات', 3, 'youtube', 'aqz-KE-bpKQ', 3100, false from c1 returning id
), lf as (
  insert into lessons (course_id, title, sort, video_provider, video_ref, duration_seconds, is_free)
  select id, 'أساسيات الرياضة الفيزيائية والرسوم البيانية', 1, 'youtube', 'aqz-KE-bpKQ', 2520, true from c4 returning id
), e1 as (
  insert into exams (course_id, lesson_id, kind, title, duration_minutes, pass_percent, max_attempts)
  select (select id from c1), id, 'exam', 'امتحان الحصة 1: شدة التيار والمقاومة', 25, 60, 3 from l1 returning id
), e2 as (
  insert into exams (course_id, lesson_id, kind, title, duration_minutes, pass_percent, max_attempts)
  select (select id from c1), id, 'exam', 'امتحان الحصة 2: قانون أوم للدوائر المغلقة', 25, 60, 3 from l2 returning id
), q1 as (
  insert into questions (exam_id, type, text, points, sort)
  select (select id from e1), 'mcq', 'في الدائرة المغلقة، عند زيادة المقاومة المتغيرة (الريوستات)، ماذا يحدث لقراءة الفولتميتر المتصل بين طرفي البطارية التي لها مقاومة داخلية r؟', 2, 1 returning id
), q2 as (
  insert into questions (exam_id, type, text, points, sort)
  select (select id from e1), 'essay', 'فسّر علمياً: تكون القوة الدافعة الكهربية للعمود دائماً أكبر من فرق الجهد بين قطبيه عند مرور تيار كهربي في الدائرة.', 4, 2 returning id
), q3 as (
  insert into questions (exam_id, type, text, points, sort)
  select (select id from e2), 'mcq', 'ثلاث مقاومات متساوية قيمة كل منها 6 أوم، تم توصيلها معاً للحصول على مقاومة مكافئة 4 أوم. كيف تم التوصيل؟', 2, 1 returning id
)
insert into options (question_id, text, is_correct, sort)
values
 ((select id from q1), 'تزداد قراءة الفولتميتر', false, 1),
 ((select id from q1), 'تقل قراءة الفولتميتر', true, 2),
 ((select id from q1), 'تظل ثابتة لا تتغير', false, 3),
 ((select id from q1), 'تنعدم القراءة تماماً', false, 4),
 ((select id from q3), 'اثنتان على التوالي ثم المجموعة مع الثالثة على التوازي', false, 1),
 ((select id from q3), 'اثنتان على التوازي ثم المجموعة مع الثالثة على التوالي', true, 2),
 ((select id from q3), 'الثلاث مقاومات على التوازي', false, 3);

insert into note_products (grade, title, description, pages, price, shipping)
select 3, 'كتاب الشرح والتدريبات — الكهربية', 'شحن لجميع المحافظات خلال 3 أيام عمل.', 240, 120, 45
where not exists (select 1 from note_products);
insert into note_products (grade, title, description, pages, price, shipping)
select 3, 'بنك أسئلة الفيزياء الحديثة', 'أكثر من 1200 سؤال بنظام الاختيار والمقالي.', 180, 95, 40
where (select count(*) from note_products) < 2;

-- courses for grades 1 and 2 so the catalogue is not empty
insert into courses (grade, title, description, kind, price, is_free, access_days, sort)
select 2, 'الحركة الموجية — الصف الثاني الثانوي', 'مقدمة الحركة الموجية وخصائصها.', 'month', 150, false, 30, 1
where not exists (select 1 from courses where grade=2);
insert into courses (grade, title, description, kind, price, is_free, access_days, sort)
select 1, 'مقدمة الفيزياء — الصف الأول الثانوي', 'أساسيات القياس والحركة.', 'month', 120, false, 30, 1
where not exists (select 1 from courses where grade=1);
