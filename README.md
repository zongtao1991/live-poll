# LivePoll — 课堂实时投票工具

主持人创建投票会话，观众输入会话码加入，实时作答。

## 快速启动

```bash
npm install
npm start
```

浏览器访问 `http://localhost:7929`

## 技术栈

- Node.js + Express
- Socket.IO（实时通信）
- better-sqlite3（持久化）
- Chart.js（结果图表）

## 功能

- 🎤 主持人创建会话，批量导入题目
- 🙋 观众通过 6 位会话码加入
- ⏱️ 倒计时控制，实时显示作答人数
- 📊 结果柱状图展示
- 💾 会话数据持久化

## 题目格式

每行一题，格式：`题目|选项1,选项2,选项3`

示例：
```
HTTP 200 表示什么？|请求成功,重定向,客户端错误,服务端错误
TCP 三次握手的第二步是？|SYN,SYN-ACK,ACK,FIN
```

## 目录结构

```
src/
  app.js       — Express + Socket.IO 入口
  db.js        — SQLite 初始化
  sessions.js  — 会话与题目数据操作
  routes.js    — REST API
  socket.js    — Socket.IO 事件处理
public/
  index.html   — 首页（创建/加入）
  host.html    — 主持人控制台
  audience.html — 观众作答页
  css/style.css
```

## 端口

默认 7929，如需修改在 `src/app.js` 中更改 `PORT`。
