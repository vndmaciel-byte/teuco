// Sala online via MQTT público (sem servidor próprio e sem cadastro).
// O estado do jogo fica numa mensagem "retida" no broker: quem entra recebe a última versão.
/* global mqtt */

export const BROKERS = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
];
const PREFIX = 'teuco/v1/';
// Só para testes locais: ?broker=ws://localhost:PORTA
const LOCAL = new URLSearchParams(location.search).get('broker');
if (LOCAL && /^ws:\/\/(localhost|127\.0\.0\.1):\d+$/.test(LOCAL)) BROKERS.unshift(LOCAL), BROKERS.length = 1;

const newer = (a, b) => !b || a.v > b.v || (a.v === b.v && a.stamp > b.stamp);

// Descobre um broker que responde (usado por quem cria a sala).
export function probeBroker(timeoutMs = 6000) {
  return new Promise(resolve => {
    let i = 0;
    const tryNext = () => {
      if (i >= BROKERS.length) return resolve(0);
      const idx = i++;
      let done = false;
      const c = mqtt.connect(BROKERS[idx], { reconnectPeriod: 0, connectTimeout: timeoutMs });
      const finish = ok => { if (done) return; done = true; c.end(true); ok ? resolve(idx) : tryNext(); };
      c.on('connect', () => finish(true));
      c.on('error', () => finish(false));
      setTimeout(() => finish(false), timeoutMs + 500);
    };
    tryNext();
  });
}

export function connectRoom({ room, broker = 0, me, onState, onPeers, onEvent, onStatus }) {
  const base = PREFIX + room;
  const peers = {};
  let state = null;
  const url = BROKERS[broker] || BROKERS[0];
  const hello = on => JSON.stringify({ id: me.id, name: me.name, joined: me.joined, on, t: Date.now() });
  const client = mqtt.connect(url, {
    clientId: 'teuco_' + me.id + '_' + Math.random().toString(36).slice(2, 7),
    keepalive: 20,
    reconnectPeriod: 2000,
    connectTimeout: 10000,
    clean: true,
    will: { topic: `${base}/p/${me.id}`, payload: hello(0), retain: true, qos: 1 },
  });

  const status = s => onStatus && onStatus(s);
  client.on('connect', () => {
    status('on');
    client.subscribe([`${base}/state`, `${base}/p/+`, `${base}/e`], { qos: 1 });
    client.publish(`${base}/p/${me.id}`, hello(1), { retain: true, qos: 1 });
  });
  client.on('reconnect', () => status('connecting'));
  client.on('offline', () => status('off'));
  client.on('close', () => status('off'));
  client.on('error', () => status('off'));
  client.on('message', (topic, buf) => {
    let data;
    try { data = JSON.parse(buf.toString()); } catch { return; }
    if (!data || typeof data !== 'object') return;
    if (topic === `${base}/state`) {
      if (newer(data, state)) { state = data; onState(state); }
    } else if (topic.startsWith(`${base}/p/`)) {
      if (typeof data.id !== 'string') return;
      peers[data.id] = { id: data.id, name: String(data.name || 'Jogador').slice(0, 20), joined: +data.joined || 0, on: !!data.on };
      onPeers({ ...peers });
    } else if (topic === `${base}/e`) {
      onEvent && onEvent(data);
    }
  });

  const wake = () => {
    if (document.visibilityState === 'visible' && !client.connected) client.reconnect();
  };
  document.addEventListener('visibilitychange', wake);
  addEventListener('online', wake);

  return {
    get state() { return state; },
    get connected() { return client.connected; },
    publish(next) {
      next.v = (state?.v || 0) + 1;
      next.stamp = Math.random().toString(36).slice(2);
      state = next;
      onState(state);
      client.publish(`${base}/state`, JSON.stringify(next), { retain: true, qos: 1 });
    },
    rename(name) {
      me.name = name;
      client.publish(`${base}/p/${me.id}`, hello(1), { retain: true, qos: 1 });
    },
    emit(data) { client.publish(`${base}/e`, JSON.stringify(data), { qos: 0 }); },
    leave() {
      client.publish(`${base}/p/${me.id}`, hello(0), { retain: true, qos: 1 }, () => client.end());
      document.removeEventListener('visibilitychange', wake);
    },
  };
}
