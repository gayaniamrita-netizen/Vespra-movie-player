// Browser stub for Node-only modules excluded from WebTorrent's browser build
const noop = () => {};
export const createServer = noop;
export const connect = noop;
export const createConnection = noop;
export const existsSync = () => false;
export const statSync = noop;
export const createReadStream = noop;
export const createWriteStream = noop;
export const cpus = () => [];
export const platform = () => 'browser';
export const tmpdir = () => '/tmp';
export const EOL = '\n';
export const parse = noop;
export const stringify = noop;
export const Client = undefined;
export const UTP_SUPPORT = false;

export default {
  createServer,
  connect,
  createConnection,
  existsSync,
  statSync,
  createReadStream,
  createWriteStream,
  cpus,
  platform,
  tmpdir,
  EOL,
  parse,
  stringify,
  Client,
  UTP_SUPPORT,
};
