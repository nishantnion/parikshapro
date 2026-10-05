// Pure builders for the AI tutor prompt, kept free of models/network so a test can pin them.
// Many students are children: no direct identifier (name, email, phone, avatar, ids) may
// reach the AI provider. The tutor only needs the exam and a rough level, so userContext is
// rebuilt from an allow-list — a new field on req.user can never leak into a prompt by accident.
const MAX_MESSAGES = 10, MAX_CONTENT = 4000, ROLES = new Set(['user', 'assistant']);

const buildTutorContext = (user) => ({ plan: String(user?.plan_type ?? 'free').slice(0, 20), total_tests: Number(user?.total_tests) || 0 });

// Returns { messages } (last MAX_MESSAGES, role/content only, each content cut to MAX_CONTENT) or { error } for bad roles / non-string / empty content.
const sanitizeTutorMessages = (messages) => {
  if (!Array.isArray(messages) || !messages.length) return { error: 'Messages required' };
  const out = [];
  for (const m of messages.slice(-MAX_MESSAGES)) {
    if (!m || !ROLES.has(m.role) || typeof m.content !== 'string' || !m.content.trim()) return { error: "Each message needs role 'user' or 'assistant' and non-empty text content" };
    // Truncate, don't reject: a rejected long message would stay in the client's history and fail every later send too.
    out.push({ role: m.role, content: m.content.slice(0, MAX_CONTENT) });
  }
  return { messages: out };
};

const buildTutorPrompt = ({ messages, examName, userContext }) => {
  const system = `You are an expert AI tutor for Indian competitive exams, specializing in ${examName}. Be concise (2-4 sentences unless complex explanation needed), encouraging, and use simple language. For math/science problems, show key steps. You can respond in Hindi if the student uses Hindi. Always relate answers to the actual exam pattern and syllabus.`;
  const ctx = buildTutorContext({ plan_type: userContext?.plan, total_tests: userContext?.total_tests });
  const history = messages.map((m, i) => (i === 0 ? `Student context: ${JSON.stringify(ctx)}\n\n${m.content}` : m.content)).join('\n\n');
  return { system, prompt: `${system}\n\nConversation:\n${history}` };
};

module.exports = { MAX_MESSAGES, MAX_CONTENT, buildTutorContext, sanitizeTutorMessages, buildTutorPrompt };
