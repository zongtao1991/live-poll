const { getDb } = require('./db');
const { nanoid } = require('nanoid');

function generateCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

function createSession(title, hostNickname, questions) {
  const db = getDb();
  const sessionId = nanoid(10);
  const hostToken = nanoid(20); // 生成主持人令牌
  let code = generateCode();
  let attempts = 0;
  const maxAttempts = 10;

  // 检查会话码是否已存在，若存在则重试
  while (attempts < maxAttempts) {
    const existing = db.prepare('SELECT id FROM sessions WHERE code = ?').get(code);
    if (!existing) break;
    code = generateCode();
    attempts++;
  }

  if (attempts >= maxAttempts) {
    throw new Error('无法生成唯一的会话码，请稍后重试');
  }

  const insertSession = db.prepare(
    'INSERT INTO sessions (id, code, title, host_nickname, host_token) VALUES (?, ?, ?, ?, ?)'
  );
  const insertQuestion = db.prepare(
    'INSERT INTO questions (id, session_id, text, type, options, time_limit, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)'
  );

  const transaction = db.transaction(() => {
    insertSession.run(sessionId, code, title, hostNickname, hostToken);
    if (questions && questions.length > 0) {
      for (let i = 0; i < questions.length; i++) {
        const q = questions[i];
        insertQuestion.run(
          nanoid(10), sessionId, q.text,
          q.type || 'single',
          JSON.stringify(q.options || []),
          q.timeLimit || 30, i
        );
      }
    }
  });
  transaction();

  return { sessionId, code, hostToken };
}

function getSession(sessionId) {
  return getDb().prepare('SELECT * FROM sessions WHERE id = ?').get(sessionId);
}

function getSessionByCode(code) {
  return getDb().prepare('SELECT * FROM sessions WHERE code = ?').get(code);
}

function getSessionQuestions(sessionId) {
  return getDb().prepare(
    'SELECT * FROM questions WHERE session_id = ? ORDER BY sort_order'
  ).all(sessionId);
}

function getQuestion(questionId) {
  return getDb().prepare('SELECT * FROM questions WHERE id = ?').get(questionId);
}

function addParticipant(sessionId, nickname) {
  const db = getDb();
  const pid = nanoid(10);
  try {
    db.prepare('INSERT INTO participants (id, session_id, nickname) VALUES (?, ?, ?)').run(pid, sessionId, nickname);
    return { id: pid, nickname };
  } catch (e) {
    if (e.message.includes('UNIQUE')) {
      return db.prepare('SELECT * FROM participants WHERE session_id = ? AND nickname = ?').get(sessionId, nickname);
    }
    throw e;
  }
}

function getParticipants(sessionId) {
  return getDb().prepare('SELECT * FROM participants WHERE session_id = ?').all(sessionId);
}

function submitAnswer(sessionId, questionId, participantId, answer) {
  const db = getDb();
  db.prepare(
    'INSERT OR REPLACE INTO answers (session_id, question_id, participant_id, answer) VALUES (?, ?, ?, ?)'
  ).run(sessionId, questionId, participantId, answer);
}

function getQuestionResults(questionId) {
  const db = getDb();
  return db.prepare(
    'SELECT answer, COUNT(*) as count FROM answers WHERE question_id = ? GROUP BY answer'
  ).all(questionId);
}

function getAnswerCount(questionId) {
  const db = getDb();
  const row = db.prepare('SELECT COUNT(*) as cnt FROM answers WHERE question_id = ?').get(questionId);
  return row.cnt;
}

function hasSubmittedAnswer(participantId, questionId) {
  const db = getDb();
  const row = db.prepare('SELECT COUNT(*) as cnt FROM answers WHERE participant_id = ? AND question_id = ?').get(participantId, questionId);
  return row.cnt > 0;
}

function updateQuestionStatus(questionId, status) {
  getDb().prepare('UPDATE questions SET status = ? WHERE id = ?').run(status, questionId);
}

function updateSessionStatus(sessionId, status) {
  getDb().prepare('UPDATE sessions SET status = ? WHERE id = ?').run(status, sessionId);
}

function deleteSession(sessionId) {
  getDb().prepare('DELETE FROM sessions WHERE id = ?').run(sessionId);
}

module.exports = {
  createSession, getSession, getSessionByCode,
  getSessionQuestions, getQuestion, addParticipant, getParticipants,
  submitAnswer, getQuestionResults, getAnswerCount, hasSubmittedAnswer,
  updateQuestionStatus, updateSessionStatus, deleteSession
};
