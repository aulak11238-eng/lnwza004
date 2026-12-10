import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

app.get('/', (_req, res) => {
  res.sendFile(path.join(__dirname, 'index (1).html'));
});

app.get('/invite', (_req, res) => {
  res.sendFile(path.join(__dirname, 'index (2).html'));
});

app.use(express.static(__dirname));

app.use((_req, res) => {
  res.sendFile(path.join(__dirname, 'index (1).html'));
});

app.listen(PORT, HOST, () => {
  console.log(`meovv Discord Studio listening on http://${HOST}:${PORT}`);
});
