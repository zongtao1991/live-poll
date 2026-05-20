const sessions = require('./sessions');

// 内存中的活跃会话状态
const activeTimers = new Map();  // sessionId → Map(questionId → { timer, endTime, question, questionIndex })
const sessionHosts = new Map();  // sessionId → socketId
const onlineUsers = new Map();   // sessionId → Map(socketId → { nickname, role })

function setupSocket(io) {
  io.on('connection', (socket) => {
    let currentSession = null;
    let currentRole = null;  // 'host' | 'participant'
    let participantId = null;

    // 主持人创建会话
    socket.on('session:create', ({ title, hostNickname, questions }) => {
      const result = sessions.createSession(title, hostNickname, questions);
      currentSession = result.sessionId;
      currentRole = 'host';
      sessionHosts.set(result.sessionId, socket.id);
      socket.join(result.sessionId);

      if (!onlineUsers.has(result.sessionId)) {
        onlineUsers.set(result.sessionId, new Map());
      }
      onlineUsers.get(result.sessionId).set(socket.id, { nickname: hostNickname, role: 'host' });

      const session = sessions.getSession(result.sessionId);
      const qs = sessions.getSessionQuestions(result.sessionId);
      socket.emit('session:created', { 
        session, 
        code: result.code, 
        hostToken: result.hostToken, 
        questions: qs 
      });
    });

    // 主持人重新加入会话（刷新页面后）
    socket.on('session:rejoin-host', ({ sessionId }) => {
      const session = sessions.getSession(sessionId);
      if (!session) {
        socket.emit('error', { message: '会话不存在' });
        return;
      }
      
      currentSession = sessionId;
      currentRole = 'host';
      sessionHosts.set(sessionId, socket.id);
      socket.join(sessionId);

      if (!onlineUsers.has(sessionId)) {
        onlineUsers.set(sessionId, new Map());
      }
      onlineUsers.get(sessionId).set(socket.id, { nickname: session.host_nickname, role: 'host' });

      const qs = sessions.getSessionQuestions(sessionId);
      const participants = sessions.getParticipants(sessionId);
      socket.emit('session:rejoined', { session, questions: qs, participants });

      // 检查是否有正在进行的题目，如果有就推送给重新加入的主持人
      const sessionTimers = activeTimers.get(currentSession);
      if (sessionTimers && sessionTimers.size > 0) {
        for (const [qid, timerData] of sessionTimers) {
          socket.emit('question:started', {
            questionId: qid,
            question: timerData.question,
            questionIndex: timerData.questionIndex,
            endTime: timerData.endTime
          });
          break; // 只推送一个活跃题目
        }
      }
    });

    // 观众加入会话
    socket.on('session:join', ({ code, nickname, sessionId, participantId: existingParticipantId }) => {
      let session, participant;
      
      // 支持两种加入方式：通过code和nickname，或通过sessionId和participantId重新加入
      if (sessionId && existingParticipantId) {
        // 重新加入场景
        session = sessions.getSession(sessionId);
        if (!session) {
          socket.emit('error', { message: '会话不存在' });
          return;
        }
        
        // 检查参与者是否存在
        const participants = sessions.getParticipants(sessionId);
        participant = participants.find(p => p.id === existingParticipantId);
        if (!participant) {
          socket.emit('error', { message: '参与者不存在' });
          return;
        }
        
        currentSession = sessionId;
        currentRole = 'participant';
        participantId = existingParticipantId;
      } else {
        // 正常加入场景
        if (!code || !nickname) {
          socket.emit('error', { message: '请提供会话码和昵称' });
          return;
        }
        
        session = sessions.getSessionByCode(code);
        if (!session) {
          socket.emit('error', { message: '会话码无效' });
          return;
        }
        participant = sessions.addParticipant(session.id, nickname);
        currentSession = session.id;
        currentRole = 'participant';
        participantId = participant.id;
      }
      
      socket.join(currentSession);

      if (!onlineUsers.has(currentSession)) {
        onlineUsers.set(currentSession, new Map());
      }
      onlineUsers.get(currentSession).set(socket.id, { 
        nickname: participant.nickname, 
        role: 'participant' 
      });

      const qs = sessions.getSessionQuestions(currentSession);
      const participants = sessions.getParticipants(currentSession);
      
      // 只有在正常加入时才通知其他用户有新参与者加入
      if (!sessionId || !existingParticipantId) {
        socket.to(currentSession).emit('participant:joined', { 
          nickname: participant.nickname, 
          count: participants.length 
        });
      }
      
      socket.emit('session:joined', { session, participant, questions: qs, participants });

      // 检查是否有正在进行的题目，如果有就推送给新加入的观众
      const sessionTimers = activeTimers.get(currentSession);
      if (sessionTimers && sessionTimers.size > 0) {
        // 一个会话应该只有一个活跃题目，取第一个
        for (const [qid, timerData] of sessionTimers) {
          // 检查参与者是否已经提交过答案
          const hasSubmitted = sessions.hasSubmittedAnswer(participantId, qid);
          
          socket.emit('question:started', {
            questionId: qid,
            question: timerData.question,
            questionIndex: timerData.questionIndex,
            endTime: timerData.endTime,
            hasSubmitted: hasSubmitted
          });
          break; // 只推送一个活跃题目
        }
      }
    });

    // 主持人开始问题
    socket.on('question:start', ({ questionId, timeLimit }) => {
      if (!currentSession || currentRole !== 'host') return;
      sessions.updateQuestionStatus(questionId, 'active');

      const question = sessions.getQuestion(questionId);
      const allQuestions = sessions.getSessionQuestions(currentSession);
      const questionIndex = allQuestions.findIndex(q => q.id === questionId);

      const endTime = Date.now() + (timeLimit || 30) * 1000;
      io.to(currentSession).emit('question:started', { 
        questionId, 
        question, 
        questionIndex,
        endTime 
      });

      // 倒计时结束
      const timer = setTimeout(() => {
        sessions.updateQuestionStatus(questionId, 'closed');
        const results = sessions.getQuestionResults(questionId);
        const total = sessions.getAnswerCount(questionId);
        io.to(currentSession).emit('question:closed', { questionId, results, total });
        
        // 清理定时器
        const sessionTimers = activeTimers.get(currentSession);
        if (sessionTimers) {
          sessionTimers.delete(questionId);
          if (sessionTimers.size === 0) {
            activeTimers.delete(currentSession);
          }
        }
      }, (timeLimit || 30) * 1000);

      // 按会话存储定时器和题目信息
      if (!activeTimers.has(currentSession)) {
        activeTimers.set(currentSession, new Map());
      }
      activeTimers.get(currentSession).set(questionId, {
        timer,
        endTime,
        question,
        questionIndex
      });
    });

    // 观众提交答案
    socket.on('answer:submit', ({ questionId, answer }) => {
      if (!currentSession || currentRole !== 'participant' || !participantId) return;
      
      // 防重复提交检查
      if (sessions.hasSubmittedAnswer(participantId, questionId)) {
        // 已提交过，忽略或返回提示
        socket.emit('answer:already-submitted', { questionId });
        return;
      }
      
      sessions.submitAnswer(currentSession, questionId, participantId, answer);

      const count = sessions.getAnswerCount(questionId);
      // 广播新的人数（不泄露具体答案）
      io.to(currentSession).emit('answer:count', { questionId, count });
      
      // 告知提交者已成功
      socket.emit('answer:submitted', { questionId });
    });

    // 主持人手动结束问题
    socket.on('question:end', ({ questionId }) => {
      if (!currentSession || currentRole !== 'host') return;
      
      // 从会话的定时器映射中获取并清除定时器
      const sessionTimers = activeTimers.get(currentSession);
      if (sessionTimers) {
        const timerData = sessionTimers.get(questionId);
        if (timerData && timerData.timer) {
          clearTimeout(timerData.timer);
          sessionTimers.delete(questionId);
          if (sessionTimers.size === 0) {
            activeTimers.delete(currentSession);
          }
        }
      }
      
      sessions.updateQuestionStatus(questionId, 'closed');
      const results = sessions.getQuestionResults(questionId);
      const total = sessions.getAnswerCount(questionId);
      io.to(currentSession).emit('question:closed', { questionId, results, total });
    });

    // 主持人结束会话
    socket.on('session:end', () => {
      if (!currentSession || currentRole !== 'host') return;
      sessions.updateSessionStatus(currentSession, 'ended');
      io.to(currentSession).emit('session:ended', {});
      cleanup(currentSession);
    });

    // 断线
    socket.on('disconnect', () => {
      if (!currentSession) return;
      const roomUsers = onlineUsers.get(currentSession);
      if (roomUsers) {
        const user = roomUsers.get(socket.id);
        roomUsers.delete(socket.id);
        if (roomUsers.size === 0) {
          onlineUsers.delete(currentSession);
        } else {
          socket.to(currentSession).emit('user:left', {
            nickname: user ? user.nickname : 'Unknown',
            count: roomUsers.size
          });
        }
      }

      // 主持人断线
      if (currentRole === 'host') {
        sessionHosts.delete(currentSession);
        
        // 检查是否有活跃题目，如果有则自动结束
        const sessionTimers = activeTimers.get(currentSession);
        if (sessionTimers && sessionTimers.size > 0) {
          for (const [qid, timerData] of sessionTimers) {
            // 清除定时器
            if (timerData.timer) {
              clearTimeout(timerData.timer);
            }
            
            // 更新数据库状态
            sessions.updateQuestionStatus(qid, 'closed');
            const results = sessions.getQuestionResults(qid);
            const total = sessions.getAnswerCount(qid);
            
            // 通知所有观众题目结束（主持人已离开）
            io.to(currentSession).emit('question:closed', { 
              questionId: qid, 
              results, 
              total,
              reason: 'host-disconnected',
              message: '主持人已离开，题目自动结束'
            });
          }
          // 清理定时器记录
          activeTimers.delete(currentSession);
        }
        
        io.to(currentSession).emit('host:disconnected', {});
      }
    });
  });
}

function cleanup(sessionId) {
  // 只清理当前会话的定时器
  const sessionTimers = activeTimers.get(sessionId);
  if (sessionTimers) {
    for (const [qid, timerData] of sessionTimers) {
      if (timerData.timer) {
        clearTimeout(timerData.timer);
      }
    }
    activeTimers.delete(sessionId);
  }
  sessionHosts.delete(sessionId);
  onlineUsers.delete(sessionId);
}

module.exports = { setupSocket };
