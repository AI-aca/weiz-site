/**
 * 이 PC 의 포트를 다른 프로그램이 쓰고 있는가. 붙어 보고(윈도는 0.0.0.0 과 127.0.0.1 을 따로 열 수 있어 여는 데 성공해도 겹칠 수 있다) 열어도 본다.
 */
import net from 'node:net';

const answers = (port, host) =>
  new Promise((resolve) => {
    const s = net.connect({ port, host });
    const end = (v) => (s.destroy(), resolve(v));
    s.setTimeout(1000, () => end(false));
    s.once('connect', () => end(true));
    s.once('error', () => end(false));
  });
const opens = (port) =>
  new Promise((resolve) => {
    const s = net.createServer();
    s.once('error', () => resolve(false));
    s.listen(port, '127.0.0.1', () => s.close(() => resolve(true)));
  });

export const portUsed = async (port) => (await Promise.all(['127.0.0.1', '::1'].map((h) => answers(port, h)))).some(Boolean) || !(await opens(port));
