// The exam catalogue: one list that routes/exams.js (what the picker offers and how a paper is built),
// config/seed.js and the docs/migrations SQL all read, so they cannot drift apart again.
//
// Source: the 2026 catalogue research, every figure checked against the conducting body's notification
// ('official') or two or more reputable secondary sources ('secondary'). No exam that is only unverified is in here (see EXCLUDED
// and docs/exam-catalogue.md), but 'official' describes the pattern as a whole: a figure the notice does not print (a question
// count, a per-question mark derived from section marks) is still derived, and its caveat says so. Regenerate the SQL with `node scripts/gen-catalogue-sql.js`.
//
// Shape per exam, as EXAM_CONFIGS always had it: name, sections [{ name, count, marking? }], duration (minutes
// for the whole sitting), marking { correct, wrong } (wrong is 0 or negative; the default for sections
// without their own `marking`) - plus group, verified, last_cycle, source and caveat. `caveat` is the honest
// limitation shown to the student, or null when the mock matches the real paper.
// Papers that are really several sittings (UPSC Prelims, CDS, NDA) are one stacked duration here, as before.

const GROUPS = [
  { id: 'engineering', label: 'Engineering' }, { id: 'medical', label: 'Medical' }, { id: 'railway', label: 'Railway' },
  { id: 'ssc', label: 'SSC' }, { id: 'defence', label: 'Defence & Police' }, { id: 'banking', label: 'Banking & Insurance' },
  { id: 'teaching', label: 'Teaching' }, { id: 'civil', label: 'Civil Services' }, { id: 'university', label: 'University' },
  { id: 'management', label: 'Management' }, { id: 'law', label: 'Law' }, { id: 'design', label: 'Design & Architecture' },
  { id: 'research', label: 'Research & Fellowship' },
];

// Defaults for the exam_categories icon / colour columns of exams that have no entry in LEGACY_META.
const GROUP_STYLE = {
  engineering: { icon: '⚙️', color: '#f7b731' }, medical: { icon: '⚕️', color: '#00d4aa' }, railway: { icon: '🚂', color: '#f97316' },
  ssc: { icon: '📋', color: '#ff6b35' }, defence: { icon: '⚔️', color: '#ef4444' }, banking: { icon: '🏦', color: '#3b82f6' },
  teaching: { icon: '🍎', color: '#14b8a6' }, civil: { icon: '🏛️', color: '#a855f7' }, university: { icon: '🎓', color: '#10b981' },
  management: { icon: '📈', color: '#8b5cf6' }, law: { icon: '⚖️', color: '#64748b' }, design: { icon: '🎨', color: '#ec4899' },
  research: { icon: '🔬', color: '#06b6d4' },
};

// The eleven exams that existed before the catalogue. They are offered with or without an exam_categories row (the fail-open
// in routes/exams.js; only an explicit is_active = 0 hides one), and keep their ids and meaning.
const LEGACY_IDS = ['jee', 'jee_adv', 'neet', 'upsc', 'ibps', 'ssc', 'gate', 'nda', 'rrb', 'cat', 'cuet'];

// Card presentation the seed already had for them. Every other exam falls back to its group's style and an
// English name_hi: there is no Hindi name here that someone did not actually write.
const LEGACY_META = {
  jee: { name_hi: 'जेईई मेन', icon: '⚙️', color: '#f7b731', subject: 'Engineering' },
  jee_adv: { name_hi: 'जेईई एडवांस्ड', icon: '🔬', color: '#e11d48', subject: 'Engineering' },
  neet: { name_hi: 'नीट यूजी', icon: '⚕️', color: '#00d4aa', subject: 'Medical' },
  upsc: { name_hi: 'यूपीएससी सीएसई', icon: '🏛️', color: '#a855f7', subject: 'Civil Services' },
  ibps: { name_hi: 'आईबीपीएस पीओ', icon: '🏦', color: '#3b82f6', subject: 'Banking' },
  ssc: { name_hi: 'एसएससी सीजीएल', icon: '📋', color: '#ff6b35', subject: 'SSC' },
  gate: { name_hi: 'गेट सीएस', icon: '💻', color: '#06b6d4', subject: 'IT Sector' },
  nda: { name_hi: 'एनडीए', icon: '⚔️', color: '#ef4444', subject: 'Defence' },
  rrb: { name_hi: 'आरआरबी एनटीपीसी', icon: '🚂', color: '#f97316', subject: 'Railways' },
  cat: { name_hi: 'कैट', icon: '📈', color: '#8b5cf6', subject: 'MBA' },
  cuet: { name_hi: 'सीयूईटी यूजी', icon: '🎓', color: '#10b981', subject: 'University' },
};

const EXAMS = {
  // ── Engineering ───────────────────────────────────────────────────────────
  jee: { name: 'JEE Main', group: 'engineering', duration: 180, marking: { correct: 4, wrong: -1 }, verified: 'official', last_cycle: 2026, source: 'https://cdnbbsr.s3waas.gov.in/s3f8e59f4b2fe7c5705bf878bbd494ccdf/uploads/2025/11/202511021649722475.pdf',
    sections: [{ name: 'Physics', count: 25 }, { name: 'Chemistry', count: 25 }, { name: 'Mathematics', count: 25 }],
    caveat: 'Numerical-value questions (5 per subject) are shown as multiple choice here; the real paper marks them +4/-1 too.' },
  jee_adv: { name: 'JEE Advanced', group: 'engineering', duration: 180, marking: { correct: 4, wrong: -1 }, verified: 'official', last_cycle: 2026, source: 'https://jeeadv.ac.in/documents/p1_english.pdf',
    sections: [{ name: 'Physics', count: 16 }, { name: 'Chemistry', count: 16 }, { name: 'Mathematics', count: 16 }],
    caveat: 'Question types change every year. Real Paper 1 has multiple-correct questions with partial marking and numerical-answer questions with no negative marking; here every question is single-answer multiple choice at +4/-1, so the maximum is 192 against the real 180. Paper 2 is a separate 3-hour paper and is not included.' },
  bitsat: { name: 'BITSAT', group: 'engineering', duration: 180, marking: { correct: 3, wrong: -1 }, verified: 'official', last_cycle: 2026, source: 'https://admissions.bits-pilani.ac.in/FD/downloads/BITSAT-2026_Brochure.pdf?22082026',
    sections: [{ name: 'Physics', count: 30 }, { name: 'Chemistry', count: 30 }, { name: 'English Proficiency', count: 10 }, { name: 'Logical Reasoning', count: 20 }, { name: 'Mathematics', count: 40 }],
    caveat: 'The 12 extra questions that unlock after answering all 130 are not included. Mathematics stream (Biology replaces it for some courses).' },
  wbjee: { name: 'WBJEE', group: 'engineering', duration: 240, marking: { correct: 1, wrong: -0.25 }, verified: 'official', last_cycle: 2026, source: 'https://cdnbbsr.s3waas.gov.in/s3d2a27e83d429f0dcae6b937cf440aeb1/uploads/2026/03/202603101506582412.pdf',
    sections: [{ name: 'Mathematics', count: 75 }, { name: 'Physics', count: 40 }, { name: 'Chemistry', count: 40 }],
    caveat: 'Category 2 (2 marks, -0.5) and Category 3 (multiple-correct, no negative) questions are scored +1/-0.25 as single-answer questions here, so the maximum is 155 against the real 200. Mathematics is a separate 2-hour paper from Physics and Chemistry.' },
  mht_cet: { name: 'MHT CET (PCM)', group: 'engineering', duration: 180, marking: { correct: 1, wrong: 0 }, verified: 'official', last_cycle: 2026, source: 'https://cetcell.mahacet.org/wp-content/uploads/2023/12/MHT-CET-2026-Information-Brochure-Updated-on-11.04.2026.pdf',
    sections: [{ name: 'Physics', count: 50 }, { name: 'Chemistry', count: 50 }, { name: 'Mathematics', count: 50, marking: { correct: 2, wrong: 0 } }],
    caveat: 'The real exam runs Physics and Chemistry in the first 90 minutes and Mathematics in the next 90, with no going back. Sections are not timed separately here. PCB group not included.' },
  kcet: { name: 'KCET (PCM)', group: 'engineering', duration: 240, marking: { correct: 1, wrong: 0 }, verified: 'secondary', last_cycle: 2026, source: 'https://www.pw.live/state-prep/exams/kcet-exam-pattern',
    sections: [{ name: 'Physics', count: 60 }, { name: 'Chemistry', count: 60 }, { name: 'Mathematics', count: 60 }],
    caveat: 'Three separate 80-minute papers over two days, shown as one 240-minute sitting. Pattern confirmed from secondary sources. Check the official notification.' },
  ts_eapcet: { name: 'TG EAPCET (Engineering)', group: 'engineering', duration: 180, marking: { correct: 1, wrong: 0 }, verified: 'official', last_cycle: 2026, source: 'https://eapcet.tgche.ac.in/TGEAPCET/Doc2026/05%20I%20Booklet%20-%20E%20-%202026.pdf',
    sections: [{ name: 'Mathematics', count: 80 }, { name: 'Physics', count: 40 }, { name: 'Chemistry', count: 40 }],
    caveat: 'Engineering stream only. Marks are normalised across sessions in the real exam.' },
  ap_eapcet: { name: 'AP EAPCET (Engineering)', group: 'engineering', duration: 180, marking: { correct: 1, wrong: 0 }, verified: 'official', last_cycle: 2026, source: 'https://cets.apsche.ap.gov.in/EAPCET/PDF/APEAPCET2026_Instruction_Booklet_Engineering_V4.pdf',
    sections: [{ name: 'Mathematics', count: 80 }, { name: 'Physics', count: 40 }, { name: 'Chemistry', count: 40 }],
    caveat: 'Engineering stream only. Marks are normalised across sessions in the real exam.' },
  keam: { name: 'KEAM (Engineering)', group: 'engineering', duration: 180, marking: { correct: 4, wrong: -1 }, verified: 'official', last_cycle: 2026, source: 'http://cee.kerala.gov.in/keam2026/pdf/Prospectus.pdf',
    sections: [{ name: 'Mathematics', count: 75 }, { name: 'Physics', count: 45 }, { name: 'Chemistry', count: 30 }],
    caveat: 'Real questions have five options; this mock uses four. Pharmacy paper not included.' },
  viteee: { name: 'VITEEE', group: 'engineering', duration: 150, marking: { correct: 4, wrong: -1 }, verified: 'official', last_cycle: 2026, source: 'https://viteee.vit.ac.in/',
    sections: [{ name: 'Mathematics', count: 40 }, { name: 'Physics', count: 35 }, { name: 'Chemistry', count: 35 }, { name: 'Aptitude', count: 10 }, { name: 'English', count: 5 }],
    caveat: 'Mathematics stream. Marking changed in 2026 to +4/-1; older mocks used +1 with no negative marking.' },
  srmjeee: { name: 'SRMJEEE (B.Tech)', group: 'engineering', duration: 150, marking: { correct: 1, wrong: 0 }, verified: 'official', last_cycle: 2026, source: 'https://static.npfs.co/accounts/171/documents/2025/11/3/abcba4bfc02e4317a76896919ae8c2f0_srmjeee-examination-pattern.pdf',
    sections: [{ name: 'Physics', count: 35 }, { name: 'Chemistry', count: 35 }, { name: 'Mathematics', count: 40 }, { name: 'English and Aptitude', count: 20 }],
    caveat: 'Mathematics stream. English and Aptitude is one 20-question block; its internal split is not published.' },
  comedk: { name: 'COMEDK UGET', group: 'engineering', duration: 180, marking: { correct: 1, wrong: 0 }, verified: 'official', last_cycle: 2026, source: 'https://www.comedk.org/about-uget-and-notification-2026',
    sections: [{ name: 'Physics', count: 60 }, { name: 'Chemistry', count: 60 }, { name: 'Mathematics', count: 60 }],
    caveat: 'Counts and marking are official; the 180-minute duration comes from secondary sources.' },
  gate: { name: 'GATE CS', group: 'engineering', duration: 180, marking: { correct: 1, wrong: -0.33 }, verified: 'official', last_cycle: 2026, source: 'https://gate2026.iitg.ac.in/question-paper-pattern.html',
    sections: [{ name: 'General Aptitude', count: 10 }, { name: 'Engineering Mathematics', count: 10 }, { name: 'Core CS', count: 45 }],
    caveat: 'Computer Science paper only. The real paper has 1- and 2-mark questions (100 marks, 2-mark MCQs at -0.67) plus multi-select and numerical questions with no negative marking; here every question is 1 mark with -0.33. The Engineering Mathematics split is approximate.' },
  ese: { name: 'UPSC ESE Prelims (Paper I)', group: 'engineering', duration: 120, marking: { correct: 2, wrong: -0.67 }, verified: 'secondary', last_cycle: 2027, source: 'https://competition.careers360.com/articles/upsc-ese-exam-pattern',
    sections: [{ name: 'General Studies and Engineering Aptitude', count: 100 }],
    caveat: 'Paper I only; Paper II is branch-specific and not included. Prelims is a screening stage. Pattern confirmed from secondary sources. Check the official notification.' },

  // ── Medical ───────────────────────────────────────────────────────────────
  neet: { name: 'NEET UG', group: 'medical', duration: 180, marking: { correct: 4, wrong: -1 }, verified: 'official', last_cycle: 2026, source: 'https://cdnbbsr.s3waas.gov.in/s37bc1ec1d9c3426357e69acd5bf320061/uploads/2026/02/202602231394640855.pdf',
    sections: [{ name: 'Physics', count: 45 }, { name: 'Chemistry', count: 45 }, { name: 'Botany', count: 45 }, { name: 'Zoology', count: 45 }],
    caveat: null },
  neet_pg: { name: 'NEET PG', group: 'medical', duration: 210, marking: { correct: 4, wrong: -1 }, verified: 'secondary', last_cycle: 2026, source: 'https://natboard.edu.in/viewnbeexam?exam=neetpg',
    sections: [{ name: 'All subjects (MBBS syllabus)', count: 180 }],
    caveat: 'The real paper is reported as five 36-question blocks of 42 minutes each with no going back; that is unconfirmed, so this mock is a single block. Pattern confirmed from secondary sources. Check the official notification.' },

  // ── Railway ───────────────────────────────────────────────────────────────
  rrb: { name: 'RRB NTPC', group: 'railway', duration: 90, marking: { correct: 1, wrong: -0.33 }, verified: 'official', last_cycle: 2025, source: 'https://rrb.indianrailways.gov.in/-/image/1762325548056Detailed_CEN_06_2025_English_com_(1',
    sections: [{ name: 'General Awareness', count: 40 }, { name: 'Mathematics', count: 30 }, { name: 'General Intelligence & Reasoning', count: 30 }],
    caveat: 'The notice calls the section split indicative only. Screening stage; marks are normalised across shifts. Based on the 2025 notification.' },
  rrb_ntpc_ug: { name: 'RRB NTPC (Undergraduate)', group: 'railway', duration: 90, marking: { correct: 1, wrong: -0.33 }, verified: 'official', last_cycle: 2025, source: 'https://rrb.indianrailways.gov.in/-/image/1762325939510Detailed_CEN_07_2025_NTPC_Under_Graduate_English.pdf/examsDocuments',
    sections: [{ name: 'General Awareness', count: 40 }, { name: 'Mathematics', count: 30 }, { name: 'General Intelligence & Reasoning', count: 30 }],
    caveat: 'The notice calls the section split indicative only. Based on the 2025 notification.' },
  rrb_group_d: { name: 'RRB Group D', group: 'railway', duration: 90, marking: { correct: 1, wrong: -0.33 }, verified: 'official', last_cycle: 2026, source: 'https://rrb.indianrailways.gov.in/-/image/1785986914371examsDocuments.pdf/examsDocuments',
    sections: [{ name: 'General Science', count: 25 }, { name: 'Mathematics', count: 25 }, { name: 'General Intelligence & Reasoning', count: 30 }, { name: 'General Awareness and Current Affairs', count: 20 }],
    caveat: 'The notice calls the section split indicative only.' },
  rrb_je: { name: 'RRB JE', group: 'railway', duration: 90, marking: { correct: 1, wrong: -0.33 }, verified: 'official', last_cycle: 2026, source: 'https://rrb.indianrailways.gov.in/-/image/1787058904504CEN_04_2026_JE_DMS_English.pdf/examsDocuments',
    sections: [{ name: 'Mathematics', count: 30 }, { name: 'General Intelligence & Reasoning', count: 25 }, { name: 'General Awareness', count: 15 }, { name: 'General Science', count: 30 }],
    caveat: 'The notice calls the section split indicative only. CBT-1 is a screening stage; CBT-2 is technical and not included.' },
  rrb_rpf_si: { name: 'RPF Sub-Inspector', group: 'railway', duration: 90, marking: { correct: 1, wrong: -0.33 }, verified: 'official', last_cycle: 2024, source: 'https://rrb.indianrailways.gov.in/-/image/17623209927210._Detailed_CEN_RPF_01_2024_SI_English.pdf/examsDocuments',
    sections: [{ name: 'Arithmetic', count: 35 }, { name: 'General Intelligence & Reasoning', count: 35 }, { name: 'General Awareness', count: 50 }],
    caveat: 'Based on the 2024 notification.' },
  rrb_rpf_constable: { name: 'RPF Constable', group: 'railway', duration: 90, marking: { correct: 1, wrong: -0.33 }, verified: 'official', last_cycle: 2024, source: 'https://rrb.indianrailways.gov.in/-/image/176225558469801_Detailed_CEN_RPF_02_2024_Constable_English.pdf/examsDocuments',
    sections: [{ name: 'Arithmetic', count: 35 }, { name: 'General Intelligence & Reasoning', count: 35 }, { name: 'General Awareness', count: 50 }],
    caveat: 'Based on the 2024 notification.' },
  rrb_section_controller: { name: 'RRB Section Controller', group: 'railway', duration: 120, marking: { correct: 1, wrong: -0.33 }, verified: 'official', last_cycle: 2026, source: 'https://rrb.indianrailways.gov.in/-/image/1784095955568FINAL_CEN_03_2026_SECTION_CONTROLLER.pdf/examsDocuments',
    sections: [{ name: 'Analytical and Mathematical Capability', count: 60 }, { name: 'Logical Capability', count: 20 }, { name: 'Mental Reasoning', count: 20 }],
    caveat: 'The notice calls the section split indicative only. The later aptitude test (CBAT) is not included.' },

  // ── SSC ───────────────────────────────────────────────────────────────────
  ssc: { name: 'SSC CGL', group: 'ssc', duration: 60, marking: { correct: 2, wrong: -0.5 }, verified: 'official', last_cycle: 2026, source: 'https://ssc.gov.in/api/attachment/uploads/masterData/NoticeBoards/Notice_of_adv_cgl_2026.pdf',
    sections: [{ name: 'General Intelligence & Reasoning', count: 25 }, { name: 'General Awareness', count: 25 }, { name: 'Quantitative Aptitude', count: 25 }, { name: 'English Comprehension', count: 25 }],
    caveat: 'The real paper has a 15-minute timer per section. Sections are not timed separately here.' },
  ssc_chsl: { name: 'SSC CHSL', group: 'ssc', duration: 60, marking: { correct: 2, wrong: -0.5 }, verified: 'official', last_cycle: 2026, source: 'https://ssc.gov.in/api/attachment/uploads/masterData/NoticeBoards/Notice_of_adv_chsl_2026.pdf',
    sections: [{ name: 'English Language (Basic Knowledge)', count: 25 }, { name: 'General Intelligence', count: 25 }, { name: 'Quantitative Aptitude (Basic Arithmetic Skill)', count: 25 }, { name: 'General Awareness', count: 25 }],
    caveat: 'The real paper has a 15-minute timer per section. Sections are not timed separately here.' },
  ssc_mts: { name: 'SSC MTS', group: 'ssc', duration: 90, marking: { correct: 3, wrong: -1 }, verified: 'official', last_cycle: 2025, source: 'https://ssc.gov.in/api/attachment/uploads/masterData/NoticeBoards/Notice_of_adv_mts_2025.pdf',
    sections: [{ name: 'Session-I: Numerical and Mathematical Ability', count: 20, marking: { correct: 3, wrong: 0 } }, { name: 'Session-I: Reasoning Ability and Problem Solving', count: 20, marking: { correct: 3, wrong: 0 } }, { name: 'Session-II: General Awareness', count: 25 }, { name: 'Session-II: English Language and Comprehension', count: 25 }],
    caveat: 'Session I (no negative marking) and Session II (-1 per wrong answer) are separate 45-minute sessions. Sections are not timed separately here. Based on the 2025 notice; the 2026 notice was not out when checked.' },
  ssc_gd: { name: 'SSC GD Constable', group: 'ssc', duration: 60, marking: { correct: 2, wrong: -0.25 }, verified: 'official', last_cycle: 2026, source: 'https://ssc.gov.in/api/attachment/uploads/masterData/NoticeBoards/Notice_of_CTGD_2026.pdf',
    sections: [{ name: 'General Intelligence & Reasoning', count: 20 }, { name: 'General Knowledge and General Awareness', count: 20 }, { name: 'Elementary Mathematics', count: 20 }, { name: 'English / Hindi', count: 20 }],
    caveat: 'Flat -0.25 per wrong answer. Based on the 2026 notice; the 2027 notice was not out when checked.' },
  ssc_cpo: { name: 'SSC CPO (Paper I)', group: 'ssc', duration: 60, marking: { correct: 1, wrong: -0.25 }, verified: 'official', last_cycle: 2026, source: 'https://ssc.gov.in/api/attachment/uploads/masterData/NoticeBoards/Notice_of_adv_capf_2026.pdf',
    sections: [{ name: 'General Intelligence & Reasoning', count: 25 }, { name: 'General Knowledge and General Awareness', count: 25 }, { name: 'Quantitative Aptitude', count: 25 }, { name: 'English Comprehension', count: 25 }],
    caveat: 'Paper I only; Paper II is not included. The real paper has a 15-minute timer per section. Sections are not timed separately here. Pattern changed in 2026 (it was 200 questions).' },
  ssc_je: { name: 'SSC JE (Paper I)', group: 'ssc', duration: 120, marking: { correct: 1, wrong: -0.25 }, verified: 'official', last_cycle: 2026, source: 'https://ssc.gov.in/api/attachment/uploads/masterData/NoticeBoards/Notice_of_adv_je_2026.pdf',
    sections: [{ name: 'General Intelligence & Reasoning', count: 50 }, { name: 'General Awareness', count: 50 }, { name: 'General Engineering', count: 100 }],
    caveat: 'Paper I only (qualifying); Paper II is engineering-only and not included. General Engineering is not branch-specific here.' },
  ssc_steno: { name: 'SSC Stenographer', group: 'ssc', duration: 120, marking: { correct: 1, wrong: -0.25 }, verified: 'official', last_cycle: 2026, source: 'https://ssc.gov.in/api/attachment/uploads/masterData/NoticeBoards/Notice_of_adv_steno_2026.pdf',
    sections: [{ name: 'General Intelligence & Reasoning', count: 50 }, { name: 'General Awareness', count: 50 }, { name: 'English Language and Comprehension', count: 100 }],
    caveat: 'The real exam has a 30, 30 and 60 minute timer per part. Sections are not timed separately here. The skill test is not included.' },

  // ── Defence & Police ──────────────────────────────────────────────────────
  cds_ima: { name: 'CDS (IMA / INA / AFA)', group: 'defence', duration: 360, marking: { correct: 0.83, wrong: -0.28 }, verified: 'official', last_cycle: 2026, source: 'https://www.upsc.gov.in/sites/default/files/Notif-CDS-II-2026-Engl-200526.pdf',
    sections: [{ name: 'English', count: 120 }, { name: 'General Knowledge', count: 120 }, { name: 'Elementary Mathematics', count: 100, marking: { correct: 1, wrong: -0.33 } }],
    caveat: 'Three separate 2-hour papers (English, General Knowledge, Elementary Mathematics) shown as one 360-minute sitting. English and GK are 100 marks over 120 questions, so marks per question are rounded (0.83 and -0.28).' },
  cds_ota: { name: 'CDS (OTA)', group: 'defence', duration: 240, marking: { correct: 0.83, wrong: -0.28 }, verified: 'official', last_cycle: 2026, source: 'https://www.upsc.gov.in/sites/default/files/Notif-CDS-II-2026-Engl-200526.pdf',
    sections: [{ name: 'English', count: 120 }, { name: 'General Knowledge', count: 120 }],
    caveat: 'Two separate 2-hour papers (English, General Knowledge) shown as one 240-minute sitting. Each is 100 marks over 120 questions, so marks per question are rounded (0.83 and -0.28).' },
  capf_ac: { name: 'UPSC CAPF (AC) Paper I', group: 'defence', duration: 120, marking: { correct: 2, wrong: -0.67 }, verified: 'official', last_cycle: 2026, source: 'https://www.upsc.gov.in/sites/default/files/ExamNotifi_CAPF_AC_Exam_2026_Eng_20022026.pdf',
    sections: [{ name: 'General Ability and Intelligence', count: 125 }],
    caveat: 'Paper I only. Paper II (essay and precis) is descriptive and not included.' },
  afcat: { name: 'AFCAT', group: 'defence', duration: 120, marking: { correct: 3, wrong: -1 }, verified: 'secondary', last_cycle: 2026, source: 'https://www.pw.live/defence/afcat-exam-pattern',
    sections: [{ name: 'General Awareness', count: 25 }, { name: 'Verbal Ability in English', count: 25 }, { name: 'Numerical Ability', count: 20 }, { name: 'Reasoning and Military Aptitude Test', count: 30 }],
    caveat: 'Section split is approximate and sources disagree on it. Technical branches also sit a separate EKT test, not included. Pattern confirmed from secondary sources. Check the official notification.' },
  agniveer_vayu_x: { name: 'Agniveervayu (Science)', group: 'defence', duration: 60, marking: { correct: 1, wrong: -0.25 }, verified: 'official', last_cycle: 2026, source: 'https://iafrecruitment.edcil.co.in/agniveervayu/pdffiles/Advt%20Agniveervayu%2002%20of%2027.pdf',
    sections: [{ name: 'Physics', count: 25 }, { name: 'Mathematics', count: 25 }, { name: 'English', count: 20 }],
    caveat: 'The real exam gives 20 minutes per section. Sections are not timed separately here. Cut-offs are on normalised, state-wise marks.' },
  agniveer_vayu_y: { name: 'Agniveervayu (Other than Science)', group: 'defence', duration: 45, marking: { correct: 1, wrong: -0.25 }, verified: 'official', last_cycle: 2026, source: 'https://iafrecruitment.edcil.co.in/agniveervayu/pdffiles/Advt%20Agniveervayu%2002%20of%2027.pdf',
    sections: [{ name: 'English', count: 20 }, { name: 'Reasoning and General Awareness (RAGA)', count: 30 }],
    caveat: 'The real exam gives 20 minutes to English and 25 to Reasoning and General Awareness. Sections are not timed separately here.' },
  agniveer_vayu_xy: { name: 'Agniveervayu (Science + Other)', group: 'defence', duration: 85, marking: { correct: 1, wrong: -0.25 }, verified: 'official', last_cycle: 2026, source: 'https://iafrecruitment.edcil.co.in/agniveervayu/pdffiles/Advt%20Agniveervayu%2002%20of%2027.pdf',
    sections: [{ name: 'Physics', count: 25 }, { name: 'Mathematics', count: 25 }, { name: 'English', count: 20 }, { name: 'Reasoning and General Awareness (RAGA)', count: 30 }],
    caveat: 'The real exam gives 20 minutes per science and English section and 25 to Reasoning and General Awareness. Sections are not timed separately here.' },
  agniveer_army_gd: { name: 'Army Agniveer GD', group: 'defence', duration: 60, marking: { correct: 2, wrong: -0.5 }, verified: 'secondary', last_cycle: 2026, source: 'https://www.pw.live/defence/exams/indian-army-agniveer-syllabus',
    sections: [{ name: 'General Knowledge', count: 15 }, { name: 'General Science', count: 15 }, { name: 'Mathematics', count: 15 }, { name: 'Logical Reasoning', count: 5 }],
    caveat: 'The negative marking value and the section counts come from secondary sources and may differ. Pattern confirmed from secondary sources. Check the official notification.' },
  delhi_police_constable: { name: 'Delhi Police Constable', group: 'defence', duration: 90, marking: { correct: 1, wrong: -0.25 }, verified: 'official', last_cycle: 2025, source: 'https://ssc.gov.in/api/attachment/uploads/masterData/NoticeBoards/Notice_of_DPCE_2025.pdf',
    sections: [{ name: 'General Knowledge / Current Affairs', count: 50 }, { name: 'Reasoning', count: 25 }, { name: 'Numerical Ability', count: 15 }, { name: 'Computer Fundamentals', count: 10 }],
    caveat: 'Based on the 2025 notice.' },
  nda: { name: 'NDA', group: 'defence', duration: 300, marking: { correct: 2.5, wrong: -0.83 }, verified: 'official', last_cycle: 2026, source: 'https://upsc.gov.in/',
    sections: [{ name: 'Mathematics', count: 120, marking: { correct: 2.5, wrong: -0.83 } }, { name: 'General Ability Test', count: 150, marking: { correct: 4, wrong: -1.33 } }],
    caveat: 'Two separate 2.5-hour UPSC papers shown as one 300-minute sitting. A wrong answer costs one third of that question\'s marks. The notice gives 300 and 600 marks; the 120 and 150 question counts come from past papers.' },

  // ── Banking & Insurance ───────────────────────────────────────────────────
  ibps: { name: 'IBPS PO', group: 'banking', duration: 60, marking: { correct: 1, wrong: -0.25 }, verified: 'official', last_cycle: 2026, source: 'https://www.ibps.in/wp-content/uploads/Detailed-Notification_CRP-PO-XVI_Final_V1_30.06.2026.pdf',
    sections: [{ name: 'English Language', count: 30 }, { name: 'Quantitative Aptitude', count: 35, marking: { correct: 0.86, wrong: -0.21 } }, { name: 'Reasoning Ability', count: 35, marking: { correct: 1.14, wrong: -0.29 } }],
    caveat: 'IBPS gives section marks (30, 30, 40), not per-question marks; per-question marks here are derived from them. The real exam has a 20-minute timer per section. Sections are not timed separately here. Prelims is qualifying only.' },
  ibps_clerk: { name: 'IBPS Clerk Prelims', group: 'banking', duration: 60, marking: { correct: 1, wrong: -0.25 }, verified: 'official', last_cycle: 2026, source: 'https://www.ibps.in/wp-content/uploads/Notification_CRP_CSA_XVI-Final.pdf',
    sections: [{ name: 'English Language', count: 30 }, { name: 'Numerical Ability', count: 35 }, { name: 'Reasoning Ability', count: 35 }],
    caveat: 'The real exam has a 20-minute timer per section. Sections are not timed separately here.' },
  ibps_rrb_po: { name: 'IBPS RRB Officer Scale I', group: 'banking', duration: 45, marking: { correct: 1, wrong: -0.25 }, verified: 'official', last_cycle: 2025, source: 'https://www.ibps.in/wp-content/uploads/CRP-RRBs-XIV_Final_AD-27.09.25.pdf',
    sections: [{ name: 'Reasoning', count: 40 }, { name: 'Quantitative Aptitude', count: 40 }],
    caveat: 'The real exam times Reasoning (25 minutes) and Quantitative Aptitude (20 minutes) separately. Sections are not timed separately here. Based on the 2025 notification.' },
  ibps_rrb_clerk: { name: 'IBPS RRB Office Assistant', group: 'banking', duration: 45, marking: { correct: 1, wrong: -0.25 }, verified: 'official', last_cycle: 2025, source: 'https://www.ibps.in/wp-content/uploads/CRP-RRBs-XIV_Final_AD-27.09.25.pdf',
    sections: [{ name: 'Reasoning', count: 40 }, { name: 'Numerical Ability', count: 40 }],
    caveat: 'The real exam times Reasoning (25 minutes) and Numerical Ability (20 minutes) separately. Sections are not timed separately here. Based on the 2025 notification.' },
  sbi_po: { name: 'SBI PO Prelims', group: 'banking', duration: 60, marking: { correct: 1, wrong: -0.25 }, verified: 'official', last_cycle: 2026, source: 'https://sbi.bank.in/csfile/18062026_1_Detailed_Adv.2026.pdf?t=1781759726353',
    sections: [{ name: 'English Language', count: 40 }, { name: 'Quantitative Aptitude', count: 30 }, { name: 'Reasoning Ability', count: 30 }],
    caveat: 'The real exam has a 20-minute timer per section. Sections are not timed separately here.' },
  sbi_clerk: { name: 'SBI Clerk Prelims', group: 'banking', duration: 60, marking: { correct: 1, wrong: -0.25 }, verified: 'official', last_cycle: 2026, source: 'https://sbi.bank.in/webfiles/uploads/files_2627/08/JA_2026_Detailed_Advt_Eng.pdf',
    sections: [{ name: 'English Language', count: 30 }, { name: 'Numerical Ability', count: 35 }, { name: 'Reasoning Ability', count: 35 }],
    caveat: 'The real exam has a 20-minute timer per section. Sections are not timed separately here.' },
  rbi_grade_b: { name: 'RBI Grade B Phase I', group: 'banking', duration: 120, marking: { correct: 1, wrong: -0.25 }, verified: 'secondary', last_cycle: 2026, source: 'https://rbidocs.rbi.org.in/rdocs/Content/PDFs/ADVTGRBDRGENERALDEPRDSIMPY202414FE01A03453453BAD9BFF7EDD198B90.PDF',
    sections: [{ name: 'General Awareness', count: 80 }, { name: 'English Language', count: 30 }, { name: 'Quantitative Aptitude', count: 30 }, { name: 'Reasoning Ability', count: 60 }],
    caveat: 'The real exam times each section separately (25, 25, 25 and 45 minutes). Sections are not timed separately here. Phase I is qualifying only. Pattern confirmed from secondary sources. Check the official notification.' },
  rbi_assistant: { name: 'RBI Assistant Prelims', group: 'banking', duration: 60, marking: { correct: 1, wrong: -0.25 }, verified: 'official', last_cycle: 2026, source: 'https://www.rbi.org.in/Scripts/BS_ViewContent.aspx?Id=4912',
    sections: [{ name: 'English Language', count: 30 }, { name: 'Numerical Ability', count: 35 }, { name: 'Reasoning Ability', count: 35 }],
    caveat: 'The real exam has a 20-minute timer per section. Sections are not timed separately here.' },
  lic_aao: { name: 'LIC AAO Prelims', group: 'banking', duration: 60, marking: { correct: 1, wrong: 0 }, verified: 'official', last_cycle: 2025, source: 'https://licindia.in/documents/d/guest/aao-generalist-notification-2025-final',
    sections: [{ name: 'Reasoning Ability', count: 35 }, { name: 'Quantitative Aptitude', count: 35 }, { name: 'English Language', count: 30 }],
    caveat: 'No negative marking. English is qualifying only and is not counted in merit. The real exam has a 20-minute timer per section. Sections are not timed separately here. Based on the 2025 notification.' },
  nabard_grade_a: { name: 'NABARD Grade A Prelims', group: 'banking', duration: 120, marking: { correct: 1, wrong: -0.25 }, verified: 'official', last_cycle: 2025, source: 'https://www.nabard.org/auth/writereaddata/CareerNotices/1512253122NABARD%20(Asstt%20Manager%20Grade%20A',
    sections: [{ name: 'Test of Reasoning', count: 20 }, { name: 'English Language', count: 30 }, { name: 'Computer Knowledge', count: 20 }, { name: 'Quantitative Aptitude', count: 20 }, { name: 'Decision Making', count: 10 }, { name: 'General Awareness', count: 20 }, { name: 'Economic and Social Issues', count: 40 }, { name: 'Agriculture and Rural Development', count: 40 }],
    caveat: 'Reasoning, English, Computer, Quantitative Aptitude and Decision Making are qualifying only; shortlisting uses General Awareness, Economic and Social Issues and Agriculture. One composite 120-minute timer. Based on the 2025 handout.' },
  sebi_grade_a: { name: 'SEBI Grade A Phase I (Paper 1)', group: 'banking', duration: 60, marking: { correct: 1, wrong: -0.25 }, verified: 'official', last_cycle: 2026, source: 'https://www.sebi.gov.in/sebi_data/careerfiles/oct-2025/1761782417659.pdf',
    sections: [{ name: 'General Awareness, English, Quantitative Aptitude and Reasoning', count: 100 }],
    caveat: 'Paper 1 only. The notification gives 100 marks but not the question count, so 100 questions at 1 mark is an assumption. Paper 2 is not included.' },

  // ── Teaching ──────────────────────────────────────────────────────────────
  ctet_p1: { name: 'CTET Paper I', group: 'teaching', duration: 150, marking: { correct: 1, wrong: 0 }, verified: 'official', last_cycle: 2026, source: 'https://cdnbbsr.s3waas.gov.in/s3443dec3062d0286986e21dc0631734c9/uploads/2026/05/202605111250310617.pdf',
    sections: [{ name: 'Child Development and Pedagogy', count: 30 }, { name: 'Language I (English)', count: 30 }, { name: 'Language II (Hindi)', count: 30 }, { name: 'Mathematics', count: 30 }, { name: 'Environmental Studies', count: 30 }],
    caveat: 'Languages are fixed to English and Hindi here; the real test lets you choose. No negative marking.' },
  ctet_p2: { name: 'CTET Paper II', group: 'teaching', duration: 150, marking: { correct: 1, wrong: 0 }, verified: 'official', last_cycle: 2026, source: 'https://cdnbbsr.s3waas.gov.in/s3443dec3062d0286986e21dc0631734c9/uploads/2026/05/202605111250310617.pdf',
    sections: [{ name: 'Child Development and Pedagogy', count: 30 }, { name: 'Language I (English)', count: 30 }, { name: 'Language II (Hindi)', count: 30 }, { name: 'Mathematics and Science', count: 60 }],
    caveat: 'Mathematics and Science variant only; the Social Studies variant is not offered here. Languages are fixed to English and Hindi. No negative marking.' },
  kvs_nvs_teacher_t1: { name: 'KVS / NVS Teacher Tier I', group: 'teaching', duration: 120, marking: { correct: 3, wrong: -1 }, verified: 'official', last_cycle: 2025, source: 'https://www.cbse.gov.in/cbsenew/documents/Detailed_Notification_KVS_NVS_2025_13112025.pdf',
    sections: [{ name: 'General Reasoning', count: 20 }, { name: 'Numeric Ability', count: 20 }, { name: 'Basic Computer Literacy', count: 20 }, { name: 'General Knowledge', count: 20 }, { name: 'Language Competency (English)', count: 10 }, { name: 'Language Competency (Hindi)', count: 10 }],
    caveat: 'The last part uses Hindi here; the real test uses the language you opt for. Tier I is a screening test; Tier II is not included.' },
  dsssb_tgt: { name: 'DSSSB TGT', group: 'teaching', duration: 120, marking: { correct: 1, wrong: -0.25 }, verified: 'official', last_cycle: 2025, source: 'https://dsssb.delhi.gov.in/sites/default/files/DSSSB/circulars-orders/advertisement_no_06-2025.pdf',
    sections: [{ name: 'Section A: General Awareness', count: 20 }, { name: 'Section A: General Intelligence & Reasoning Ability', count: 20 }, { name: 'Section A: Arithmetical & Numerical Ability', count: 20 }, { name: 'Section A: Hindi Language & Comprehension', count: 20 }, { name: 'Section A: English Language & Comprehension', count: 20 }, { name: 'Section B: Subject Knowledge and Teaching Methodology', count: 100 }],
    caveat: 'Section B is generic here; the real paper tests the subject of your post. Minimum qualifying marks apply to Section B only.' },
  dsssb_prt: { name: 'DSSSB Primary Teacher', group: 'teaching', duration: 120, marking: { correct: 1, wrong: -0.25 }, verified: 'official', last_cycle: 2025, source: 'https://dsssb.delhi.gov.in/sites/default/files/DSSSB/circulars-orders/final_advt_no_05-2025_asstt_teacher_primary.pdf',
    sections: [{ name: 'Section A: General Intelligence & Reasoning Ability', count: 20 }, { name: 'Section A: General Awareness', count: 20 }, { name: 'Section A: Arithmetical & Numerical Ability', count: 20 }, { name: 'Section A: English Language & Comprehension', count: 20 }, { name: 'Section A: Hindi Language & Comprehension', count: 20 }, { name: 'Section B: Curriculum and Teaching Methodology', count: 100 }],
    caveat: 'Minimum qualifying marks apply to Section B only.' },

  // ── Civil Services ────────────────────────────────────────────────────────
  upsc: { name: 'UPSC CSE Prelims', group: 'civil', duration: 240, marking: { correct: 2, wrong: -0.67 }, verified: 'official', last_cycle: 2026, source: 'https://www.upsc.gov.in/sites/default/files/Notif-CSP-2026-Engl-060226Rev.pdf',
    sections: [{ name: 'General Studies', count: 100 }, { name: 'CSAT', count: 80, marking: { correct: 2.5, wrong: -0.83 } }],
    caveat: 'Paper I (merit) and CSAT (qualifying at 33%) are separate 2-hour papers shown as one 240-minute sitting. Question counts and marks per question follow past papers, not the notification.' },
  upsc_apfc: { name: 'UPSC EPFO APFC', group: 'civil', duration: 120, marking: { correct: 2.5, wrong: -0.83 }, verified: 'official', last_cycle: 2026, source: 'https://www.upsc.gov.in/sites/default/files/AdvtNo-52-2026-Special-Engl-210826.pdf',
    sections: [{ name: 'Recruitment Test (all subjects)', count: 120 }],
    caveat: 'The notice gives 300 marks and 2 hours but not the question count; 120 questions at 2.5 marks comes from secondary sources.' },
  uppsc_pcs: { name: 'UPPSC PCS Prelims', group: 'civil', duration: 240, marking: { correct: 1.33, wrong: -0.44 }, verified: 'official', last_cycle: 2026, source: 'https://uppsc.up.nic.in/OuterPages/View_Enclosure.aspx?ID=114&flag=E&FID=929',
    sections: [{ name: 'Paper I: General Studies', count: 150 }, { name: 'Paper II: General Studies (CSAT)', count: 100, marking: { correct: 2, wrong: -0.67 } }],
    caveat: 'Paper I (merit) and Paper II (qualifying at 33%) are separate 2-hour papers shown as one 240-minute sitting. Marks per question are derived from 200 marks per paper.' },
  bpsc: { name: 'BPSC CCE Prelims', group: 'civil', duration: 120, marking: { correct: 1, wrong: -0.33 }, verified: 'secondary', last_cycle: 2026, source: 'https://bpsc.bihar.gov.in/wp-content/uploads/BPSC_content/Notices/Advertisement-Integrated-72th-CCE-PT_BPSC-20260505-p1euvo.pdf',
    sections: [{ name: 'General Studies', count: 150 }],
    caveat: 'The real OMR sheet has a fifth option E to leave a question blank, and a blank is penalised; this mock has four options and no such rule. Pattern confirmed from secondary sources. Check the official notification.' },
  mppsc: { name: 'MPPSC Prelims', group: 'civil', duration: 240, marking: { correct: 3, wrong: -1 }, verified: 'official', last_cycle: 2026, source: 'https://mppsc.mp.gov.in/uploads/syllabus/Exam_Plan_and_Syllabus_State_Service_Examination_2026_Dated_05_01_2026.pdf',
    sections: [{ name: 'Paper I: General Studies', count: 100 }, { name: 'Paper II: General Aptitude (CSAT)', count: 100 }],
    caveat: 'Paper I (merit) and Paper II (qualifying) are separate 2-hour papers shown as one 240-minute sitting. New 2026 pattern (+3/-1). The official PDF is only partly machine-readable, so the duration comes from a secondary source.' },
  rpsc_ras: { name: 'RPSC RAS Prelims', group: 'civil', duration: 180, marking: { correct: 1.33, wrong: -0.44 }, verified: 'official', last_cycle: 2026, source: 'https://rpsc.rajasthan.gov.in/Static/Syllabus/7D943B35-2D9E-4E50-BC3E-3726268AE18B.pdf',
    sections: [{ name: 'General Knowledge and General Science', count: 150 }],
    caveat: 'The notice words the penalty as \'1/3 mark\'; it is treated here as one third of the question\'s marks. Marks per question are derived from 200 marks.' },
  hpsc_hcs: { name: 'HPSC HCS Prelims', group: 'civil', duration: 240, marking: { correct: 1, wrong: -0.25 }, verified: 'official', last_cycle: 2026, source: 'https://hpsc.gov.in/Portals/0/Advt_22_2026_HCS_Ex_Br_30_01_2026_1.pdf',
    sections: [{ name: 'Paper I: General Studies', count: 100 }, { name: 'Paper II: CSAT', count: 100 }],
    caveat: 'Paper I (merit) and Paper II (qualifying at 33%) are separate 2-hour papers shown as one 240-minute sitting. The notice gives 100 marks per paper but not the question count. The real OMR sheet has a fifth option E to leave a question blank.' },

  // ── University ────────────────────────────────────────────────────────────
  nest: { name: 'NEST (National Entrance Screening Test)', group: 'university', duration: 180, marking: { correct: 3, wrong: -1 }, verified: 'official', last_cycle: 2026, source: 'https://www.nestexam.in/docs/26/NEST2026_Brochure_Syllabus_Updated_12Jan2026.pdf',
    sections: [{ name: 'Biology', count: 20 }, { name: 'Chemistry', count: 20 }, { name: 'Mathematics', count: 20 }, { name: 'Physics', count: 20 }],
    caveat: 'Only your best three section scores count toward the real merit score; here all four are scored.' },
  iat: { name: 'IISER Aptitude Test (IAT)', group: 'university', duration: 180, marking: { correct: 4, wrong: -1 }, verified: 'secondary', last_cycle: 2026, source: 'https://news.careers360.com/iiser-iat-2026-registration-closes-on-april-13-at-iiseradmission-in-exam-date-june-7-iits-iacs-iisc-iiest-shibpur-pattern',
    sections: [{ name: 'Physics', count: 15 }, { name: 'Chemistry', count: 15 }, { name: 'Mathematics', count: 15 }, { name: 'Biology', count: 15 }],
    caveat: 'Pattern confirmed from secondary sources. Check the official notification.' },
  cuet: { name: 'CUET UG', group: 'university', duration: 180, marking: { correct: 5, wrong: -1 }, verified: 'official', last_cycle: 2026, source: 'https://www.ctuap.ac.in/wp-content/uploads/2026/01/CUET-UG-2026-Information-Bulletin.pdf',
    sections: [{ name: 'Language', count: 50 }, { name: 'Domain Subject', count: 50 }, { name: 'General Test', count: 50 }],
    caveat: 'Each real CUET paper is 50 questions in 60 minutes and you pick up to five papers; this mock stacks three (Language, Domain Subject, General Test) into 180 minutes.' },
  ipmat_indore: { name: 'IPMAT Indore', group: 'university', duration: 120, marking: { correct: 4, wrong: -1 }, verified: 'secondary', last_cycle: 2026, source: 'https://iimidr.ac.in/wp-content/uploads/2026/01/AdmissionProcedure_IPM-2026-31_-Domestic-Applicants.pdf',
    sections: [{ name: 'Quantitative Ability (MCQ)', count: 30 }, { name: 'Quantitative Ability (Short Answer)', count: 15, marking: { correct: 4, wrong: 0 } }, { name: 'Verbal Ability', count: 45 }],
    caveat: 'Type-in answers are shown as multiple choice here. Sections are not timed separately here. The real exam gives 40 minutes per section, locked, with no negative marking on the short-answer section. Question counts come from secondary sources. Pattern confirmed from secondary sources. Check the official notification.' },
  ipmat_rohtak: { name: 'IPM AT Rohtak', group: 'university', duration: 120, marking: { correct: 4, wrong: -1 }, verified: 'official', last_cycle: 2026, source: 'https://www.iimrohtak.ac.in/ipm-admission.php',
    sections: [{ name: 'Quantitative Ability', count: 40 }, { name: 'Logical Reasoning', count: 40 }, { name: 'Verbal Ability', count: 40 }],
    caveat: 'The optional 20-question legal reasoning add-on is not included.' },
  jipmat: { name: 'JIPMAT', group: 'university', duration: 150, marking: { correct: 4, wrong: -1 }, verified: 'official', last_cycle: 2026, source: 'https://exams.nta.nic.in/jipmat/',
    sections: [{ name: 'Quantitative Aptitude', count: 33 }, { name: 'Data Interpretation and Logical Reasoning', count: 33 }, { name: 'Verbal Ability and Reading Comprehension', count: 34 }],
    caveat: null },
  set_symbiosis: { name: 'Symbiosis SET', group: 'university', duration: 60, marking: { correct: 1, wrong: 0 }, verified: 'official', last_cycle: 2026, source: 'https://d107tqdgn7te45.cloudfront.net/assets/pdf/SET_2026_Bulletin_new.pdf',
    sections: [{ name: 'General English', count: 16 }, { name: 'Quantitative', count: 16 }, { name: 'General Awareness', count: 16 }, { name: 'Analytical and Logical Reasoning', count: 12 }],
    caveat: null },
  nchm_jee: { name: 'NCHM JEE', group: 'university', duration: 120, marking: { correct: 4, wrong: -1 }, verified: 'official', last_cycle: 2026, source: 'https://cdnbbsr.s3waas.gov.in/s388a839f2f6f1427879fc33ee4acf4f66/uploads/2025/12/20260102470139941.pdf',
    sections: [{ name: 'Numerical Ability and Analytical Aptitude', count: 15 }, { name: 'Reasoning and Logical Deduction', count: 15 }, { name: 'General Knowledge and Current Affairs', count: 15 }, { name: 'English Language', count: 45 }, { name: 'Aptitude for Service Sector', count: 30 }],
    caveat: 'Many websites still show an older 200-question pattern; this follows the official 2026 bulletin.' },

  // ── Management ────────────────────────────────────────────────────────────
  cat: { name: 'CAT', group: 'management', duration: 120, marking: { correct: 3, wrong: -1 }, verified: 'secondary', last_cycle: 2025, source: 'https://iimcat.ac.in/',
    sections: [{ name: 'Verbal Ability & RC', count: 24 }, { name: 'Data Interpretation & LR', count: 22 }, { name: 'Quantitative Aptitude', count: 22 }],
    caveat: 'Type-in answers (about 17 of the 68 questions in the real paper, no negative marking) are shown as multiple choice and scored +3/-1 here. Sections are not timed separately here. The real exam gives 40 minutes per section, locked. Pattern confirmed from secondary sources. Check the official notification.' },
  xat: { name: 'XAT', group: 'management', duration: 180, marking: { correct: 1, wrong: -0.25 }, verified: 'official', last_cycle: 2026, source: 'https://www.xatonline.in/assets/pdf/XAT-2026-Overview-2.pdf',
    sections: [{ name: 'Verbal Ability and Logical Reasoning (VA and LR)', count: 26 }, { name: 'Decision Making (DM)', count: 21 }, { name: 'Quantitative Ability and Data Interpretation (QA and DI)', count: 28 }, { name: 'General Knowledge (GK)', count: 20, marking: { correct: 1, wrong: 0 } }],
    caveat: 'Counts are approximate, as in the official text. The 0.10 penalty for skipping more than 8 questions and the separate 10-minute General Knowledge part (not in the percentile) are not modelled.' },
  snap: { name: 'SNAP', group: 'management', duration: 60, marking: { correct: 1, wrong: -0.25 }, verified: 'official', last_cycle: 2026, source: 'https://www.snaptest.org/documents/SNAP-2026-Bulletin.pdf',
    sections: [{ name: 'General English', count: 10 }, { name: 'Analytical and Logical Reasoning', count: 20 }, { name: 'Quantitative, Data Interpretation and Data Sufficiency', count: 20 }, { name: 'Ethics, Morality and Values', count: 10 }],
    caveat: 'Pattern changed in 2026 with a new Ethics, Morality and Values section.' },
  cmat: { name: 'CMAT', group: 'management', duration: 180, marking: { correct: 4, wrong: -1 }, verified: 'official', last_cycle: 2026, source: 'https://cdnbbsr.s3waas.gov.in/s3a381c2c35c9157f6b67fd07d5a200ae1/uploads/2025/10/202510171049586023.pdf',
    sections: [{ name: 'Quantitative Techniques and Data Interpretation', count: 20 }, { name: 'Logical Reasoning', count: 20 }, { name: 'Language Comprehension', count: 20 }, { name: 'General Awareness', count: 20 }, { name: 'Innovation and Entrepreneurship', count: 20 }],
    caveat: null },
  mat: { name: 'MAT', group: 'management', duration: 120, marking: { correct: 1, wrong: -0.25 }, verified: 'official', last_cycle: 2026, source: 'https://mat.aima.in/',
    sections: [{ name: 'Language Comprehension', count: 30 }, { name: 'Intelligence and Critical Reasoning', count: 30 }, { name: 'Mathematical Skills', count: 30 }, { name: 'Data Analysis and Sufficiency', count: 30 }, { name: 'Economic and Business Environment', count: 30 }],
    caveat: 'The +1 per correct answer is from secondary sources; the section layout and the negative marking are official.' },

  // ── Law ───────────────────────────────────────────────────────────────────
  clat_ug: { name: 'CLAT UG', group: 'law', duration: 120, marking: { correct: 1, wrong: -0.25 }, verified: 'official', last_cycle: 2027, source: 'https://consortiumofnlus.ac.in/clat-2027/ug-question-format.html',
    sections: [{ name: 'English Language', count: 24 }, { name: 'Current Affairs including General Knowledge', count: 30 }, { name: 'Legal Reasoning', count: 30 }, { name: 'Logical Reasoning', count: 24 }, { name: 'Quantitative Techniques', count: 12 }],
    caveat: 'The real paper is passage-based. Section counts are the mid-points of the official ranges.' },
  clat_pg: { name: 'CLAT PG', group: 'law', duration: 120, marking: { correct: 1, wrong: -0.25 }, verified: 'official', last_cycle: 2027, source: 'https://consortiumofnlus.ac.in/clat-2027/pg-question-format.html',
    sections: [{ name: 'Objective MCQ (Constitutional Law and other areas of law)', count: 120 }],
    caveat: 'Descriptive part not included (two essays, 50 marks). Marks shown are for the 120 objective questions only, and no official per-subject split is published.' },
  ailet: { name: 'AILET', group: 'law', duration: 120, marking: { correct: 1, wrong: -0.25 }, verified: 'official', last_cycle: 2027, source: 'https://nationallawuniversitydelhi.in/ballb/exam-details.html',
    sections: [{ name: 'English Language', count: 50 }, { name: 'Current Affairs and General Knowledge', count: 30 }, { name: 'Logical Reasoning (legal principles may be used; no legal knowledge needed)', count: 70 }],
    caveat: 'Pattern changed: the Legal Aptitude and Elementary Mathematics sections were dropped.' },
  mhcet_law_3yr: { name: 'MH CET Law (3-year)', group: 'law', duration: 120, marking: { correct: 1, wrong: 0 }, verified: 'secondary', last_cycle: 2026, source: 'https://law.careers360.com/articles/mh-cet-law-exam-pattern',
    sections: [{ name: 'Legal Aptitude and Legal Reasoning', count: 24 }, { name: 'General Knowledge with Current Affairs', count: 32 }, { name: 'Logical and Analytical Reasoning', count: 24 }, { name: 'English Language', count: 40 }],
    caveat: 'Pattern confirmed from secondary sources. Check the official notification.' },
  mhcet_law_5yr: { name: 'MH CET Law (5-year)', group: 'law', duration: 120, marking: { correct: 1, wrong: 0 }, verified: 'secondary', last_cycle: 2026, source: 'https://law.careers360.com/articles/mh-cet-law-exam-pattern',
    sections: [{ name: 'Legal Aptitude and Legal Reasoning', count: 32 }, { name: 'General Knowledge with Current Affairs', count: 24 }, { name: 'Logical and Analytical Reasoning', count: 32 }, { name: 'English Language', count: 24 }, { name: 'Mathematics Aptitude (class 10 level)', count: 8 }],
    caveat: 'Pattern confirmed from secondary sources. Check the official notification.' },

  // Design & Architecture: none yet (every candidate was unverified or needs drawing / type-in answers - see EXCLUDED)

  // ── Research & Fellowship ─────────────────────────────────────────────────
  ugc_net_p1: { name: 'UGC NET Paper 1', group: 'research', duration: 60, marking: { correct: 2, wrong: 0 }, verified: 'official', last_cycle: 2026, source: 'https://cdnbbsr.s3waas.gov.in/s301eee509ee2f68dc6014898c309e86bf/uploads/2026/04/202604301078678748.pdf',
    sections: [{ name: 'Teaching and Research Aptitude', count: 50 }],
    caveat: 'In the real exam Paper 1 and Paper 2 are one continuous 180-minute sitting; 60 minutes is a standalone Paper 1 practice length. No negative marking.' },
  csir_net_ls: { name: 'CSIR NET Life Sciences', group: 'research', duration: 180, marking: { correct: 2, wrong: -0.5 }, verified: 'official', last_cycle: 2025, source: 'https://csirnet.nta.ac.in/images/infomration-bulletin-of-csir-june-2025.pdf',
    sections: [{ name: 'Part A: General Aptitude', count: 15 }, { name: 'Part B: Life Sciences', count: 35 }, { name: 'Part C: Analytical', count: 25, marking: { correct: 4, wrong: -1 } }],
    caveat: 'The real paper has 20, 50 and 75 questions but counts only the first 15, 35 and 25 you answer; this mock gives exactly 15, 35 and 25. Life Sciences only. Based on the 2025 bulletin.' },

};

// Researched and left out on purpose. docs/exam-catalogue.md prints this; add an exam to EXAMS only once the reason goes away.
const EXCLUDED = [
  { id: 'rrb_alp', name: 'RRB ALP CBT-1', why: 'Total (75 questions, 60 minutes, -1/3) is official, but the notice gives no per-section counts; the 20/25/30 split is a secondary estimate.' },
  { id: 'wbcs', name: 'WBCS Prelims', why: 'The official scheme says only "negative marking"; the fraction is unverified (0.25 vs 0.33 in different sources).' },
  { id: 'lic_assistant', name: 'LIC Assistant Prelims', why: 'Unverified: no current cycle (last held 2019); only the Main handout was readable.' },
  { id: 'navy_agniveer_ssr', name: 'Navy Agniveer SSR (INET)', why: 'Unverified: official PDFs are 404; per-subject counts are not confirmed anywhere reliable.' },
  { id: 'coast_guard_navik_gd', name: 'Coast Guard Navik GD', why: 'Unverified: the exam is moving to SSC for the 01/27 and 02/27 batches and the new pattern is not published.' },
  { id: 'nid_dat_prelims', name: 'NID DAT Prelims', why: 'Unverified: sources conflict, and most marks are drawing / subjective.' },
  { id: 'lsat_india', name: 'LSAT-India', why: 'Unverified and reported discontinued from 2025.' },
  { id: 'iift', name: 'IIFT MBA (IB)', why: 'No standalone written exam this cycle; admission uses the CAT score. Practise with CAT.' },
  { id: 'icar_aieea_pg', name: 'ICAR AIEEA (PG) / AICE-JRF', why: 'Unverified: no official NTA bulletin could be retrieved.' },
  { id: 'up_police_constable', name: 'UP Police Constable', why: 'Sources conflict on duration (120 vs 150 minutes) and negative marking (none vs 0.25); the official site was unreachable.' },
  { id: 'ssc_selection_post', name: 'SSC Selection Post (Phase XIV)', why: 'Secondary sources only and they describe an expected pattern; it varies by phase and by qualification level, so a fixed mock would mislead.' },
  { id: 'nmat', name: 'NMAT by GMAC', why: 'Adaptive, with scaled scores (12-120 per section) and no per-question marks; a raw-score mock would misrepresent it.' },
  { id: 'nata', name: 'NATA', why: 'Part A is a drawing test and Part B is adaptive with numeric answers; per-question marks and negative marking are not printed in the brochure.' },
  { id: 'uceed', name: 'UCEED', why: 'Only 28 of the 59 items are plain MCQs; the rest are numeric, multi-select and drawing, which carry most of the marks.' },
  { id: 'ceed', name: 'CEED', why: 'Note only: the drawing and design Part B carries 75% of the score and cannot be mocked.' },
  { id: 'jee_main_paper2a', name: 'JEE Main Paper 2A (B.Arch)', why: 'Note only: includes a drawing test and numeric-value questions.' },
  { id: 'jee_main_paper2b', name: 'JEE Main Paper 2B (B.Planning)', why: 'Note only: includes numeric-value questions; low demand.' },
];

// A free or paid paper is a cut-down of the real one: `total` questions spread over the sections in proportion to their real
// counts, by largest remainder, so the paper is exactly `total` long (a flat "at least 2 per section" made NABARD a 18-question
// "15-question" paper). Every section keeps at least one question while total >= the number of sections; below that the largest
// sections get one each and the rest are dropped. A total at or above the real size returns the real paper.
const scaleSections = (sections, total) => {
  const sum = sections.reduce((a, s) => a + s.count, 0);
  if (!(total < sum)) return sections.map(s => ({ ...s }));
  const n = sections.length, ideal = sections.map(s => s.count * total / sum);
  let alloc;
  if (total < n) {
    const top = new Set(sections.map((_, i) => i).sort((a, b) => sections[b].count - sections[a].count || a - b).slice(0, Math.max(0, total)));
    alloc = sections.map((_, i) => (top.has(i) ? 1 : 0));
  } else {
    alloc = ideal.map((x, i) => Math.min(sections[i].count, Math.max(1, Math.floor(x))));
    let cur = alloc.reduce((a, b) => a + b, 0);
    const pick = (ok, better) => { let b = -1; for (let i = 0; i < n; i++) if (ok(i) && (b < 0 || better(i, b))) b = i; return b; };
    while (cur < total) { alloc[pick(i => alloc[i] < sections[i].count, (i, b) => ideal[i] - alloc[i] > ideal[b] - alloc[b])]++; cur++; }
    while (cur > total) { alloc[pick(i => alloc[i] > 1, (i, b) => ideal[i] - alloc[i] < ideal[b] - alloc[b])]--; cur--; }
  }
  return sections.map((s, i) => ({ ...s, count: alloc[i] })).filter(s => s.count > 0);
};

const totalQuestions = (e) => e.sections.reduce((a, s) => a + s.count, 0);
// Display name of an exam by id (own keys only: a user-supplied 'constructor' must not resolve to a function).
const examName = (id) => (Object.prototype.hasOwnProperty.call(EXAMS, id) ? EXAMS[id].name : undefined);
const groupLabel = (id) => (GROUPS.find(g => g.id === id) || {}).label;

// The exam_categories row for an exam: what config/seed.js upserts and what the migration SQL inserts.
const categoryRow = (id) => {
  const e = EXAMS[id], m = LEGACY_META[id] || {}, st = GROUP_STYLE[e.group];
  return { id, name: e.name, name_hi: m.name_hi || e.name, icon: m.icon || st.icon, color: m.color || st.color, subject: m.subject || groupLabel(e.group), sections_config: e.sections, total_questions: totalQuestions(e), duration_minutes: e.duration, marking_scheme: e.marking };
};

module.exports = { GROUPS, GROUP_STYLE, LEGACY_IDS, LEGACY_META, EXAMS, EXCLUDED, totalQuestions, scaleSections, examName, groupLabel, categoryRow };
