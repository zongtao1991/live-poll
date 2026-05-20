const express = require('express');
const router = express.Router();
const sessions = require('./sessions');

// 会话详情
router.get('/sessions/:id', (req, res) => {
  const session = sessions.getSession(req.params.id);
  if (!session) return res.status(404).json({ error: '会话不存在' });
  const questions = sessions.getSessionQuestions(req.params.id);
  const participants = sessions.getParticipants(req.params.id);
  res.json({ session, questions, participants });
});

// 通过 code 查找
router.get('/sessions/code/:code', (req, res) => {
  const session = sessions.getSessionByCode(req.params.code);
  if (!session) return res.status(404).json({ error: '会话码无效' });
  res.json(session);
});

// 问题结果
router.get('/questions/:id/results', (req, res) => {
  const results = sessions.getQuestionResults(req.params.id);
  const total = sessions.getAnswerCount(req.params.id);
  res.json({ results, total });
});

// 删除会话（需要主持人令牌验证）
router.delete('/sessions/:id', (req, res) => {
  const sessionId = req.params.id;
  const hostToken = req.headers['x-host-token'] || req.body.hostToken;
  
  if (!hostToken) {
    return res.status(401).json({ error: '未授权操作：需要主持人令牌' });
  }
  
  const session = sessions.getSession(sessionId);
  if (!session) {
    return res.status(404).json({ error: '会话不存在' });
  }
  
  if (session.host_token !== hostToken) {
    return res.status(403).json({ error: '未授权操作：令牌无效' });
  }
  
  sessions.deleteSession(sessionId);
  res.json({ ok: true });
});

module.exports = router;
