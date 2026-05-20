const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const { getDb } = require('./db');
const { setupSocket } = require('./socket');
const routes = require('./routes');

const PORT = 7929;
const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'public')));
app.use('/api', routes);

getDb();
setupSocket(io);

server.listen(PORT, () => {
  console.log(`LivePoll running on http://localhost:${PORT}`);
});
