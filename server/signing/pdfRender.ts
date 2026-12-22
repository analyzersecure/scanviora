/** DOC SCAN — server-side A4 PDF generator through the Chrome DevTools Protocol.
 * Node 22+; Chrome/Chromium required. Does not write HTML/signature to disk.
 * For real deployment isolate this browser process and restrict access to local admin only.
 */
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

function chromePath(): string {
  if (process.env.DOC_SCAN_CHROME_PATH) return process.env.DOC_SCAN_CHROME_PATH;
  if (process.platform === 'win32') {
    const root = process.env.PROGRAMFILES || 'C:\\Program Files';
    return path.join(root, 'Google', 'Chrome', 'Application', 'chrome.exe');
  }
  if (process.platform === 'darwin') return '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  return '/usr/bin/chromium';
}

// Browser CDP is local only. No external dependencies, networks, images or scripts.
export async function htmlToA4Pdf(html: string): Promise<Buffer> {
  const profile = await mkdtemp(path.join(os.tmpdir(), 'docscan-pdf-'));
  const args = [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--disable-background-networking', '--disable-extensions', '--disable-sync',
    '--no-proxy-server', '--remote-debugging-port=0', '--remote-allow-origins=*',
    '--disable-gpu', '--disable-gpu-sandbox', '--disable-software-rasterizer', '--disable-dev-shm-usage',
    `--user-data-dir=${profile}`,
    '--window-size=1100,1400', 'about:blank',
  ];
  // The Windows service account used by Scanviora cannot launch Chrome's renderer
  // sandbox. The renderer receives sanitized, script-free HTML and has no network
  // access, so retain the isolated throwaway profile while disabling that sandbox.
  if (process.platform === 'win32' || (process.platform === 'linux' && process.getuid?.() === 0)) {
    args.push('--no-sandbox');
  }
  const child = spawn(chromePath(), args, { stdio: 'ignore', windowsHide: true });
  let socket: WebSocket | undefined;
  let nextId = 1;
  const waiting = new Map<number, { ok: (v: any) => void; fail: (e: Error) => void }>();
  let sessionId: string | undefined;
  const rpcTimeoutMs = Math.max(1000, Math.min(30000, Number(process.env.DOC_SCAN_CHROME_RPC_TIMEOUT_MS || 12000)));
  const rpc = (method: string, params: Record<string, unknown> = {}, sid?: string) => {
    const id = nextId++;
    return new Promise<any>((ok, fail) => {
      const timer = setTimeout(() => {
        if (!waiting.delete(id)) return;
        fail(new Error(`Chrome RPC timeout: ${method}`));
      }, rpcTimeoutMs);
      waiting.set(id, {
        ok: (value) => { clearTimeout(timer); ok(value); },
        fail: (error) => { clearTimeout(timer); fail(error); },
      });
      try {
        socket!.send(JSON.stringify({ id, method, params, ...(sid ? { sessionId: sid } : {}) }));
      } catch (error) {
        clearTimeout(timer);
        waiting.delete(id);
        fail(error);
      }
    });
  };
  const watchdog = setTimeout(() => child.kill(), 30000);
  watchdog.unref?.();
  try {
    let port = '';
    let socketPath = '';
    for (let i=0;i<150;i++) {
      if (child.exitCode !== null) throw new Error('Chrome exited before CDP initialization. Check DOC_SCAN_CHROME_PATH.');
      try {
        const text = await readFile(path.join(profile,'DevToolsActivePort'),'utf8');
        const lines = text.trim().split(/\r?\n/);
        port=lines[0];socketPath=lines[1];break;
      } catch { await sleep(100); }
    }
    if (!port || !socketPath || !/^\d+$/.test(port)) throw new Error('Chrome did not start. Set DOC_SCAN_CHROME_PATH to Chrome executable.');
    socket = new WebSocket(`ws://127.0.0.1:${port}${socketPath}`);
    await new Promise<void>((resolve,reject) => {
      socket!.addEventListener('open',()=>resolve(),{once:true});
      socket!.addEventListener('error',()=>reject(new Error('Chrome CDP connection failed')),{once:true});
    });
    socket.addEventListener('message',(event) => {
      try {
        const msg = JSON.parse(String(event.data));
        const p = waiting.get(msg.id);
        if (!p) return;
        waiting.delete(msg.id);
        if (msg.error) p.fail(new Error(msg.error.message)); else p.ok(msg.result ?? {});
      } catch { /* ignore non-result events */ }
    });
    socket.addEventListener('close', () => {
      for (const [id, pending] of waiting) {
        pending.fail(new Error('Chrome CDP connection closed'));
        waiting.delete(id);
      }
    });
    const target = await rpc('Target.createTarget', {url:'about:blank'});
    sessionId = (await rpc('Target.attachToTarget', {targetId:target.targetId,flatten:true})).sessionId;
    await rpc('Page.enable',{},sessionId);
    await rpc('Network.enable',{},sessionId);
    await rpc('Network.setBlockedURLs',{urls:['http://*','https://*','file://*']},sessionId);
    await rpc('Emulation.setScriptExecutionDisabled',{value:true},sessionId);
    const frame = (await rpc('Page.getFrameTree',{},sessionId)).frameTree.frame.id;
    await rpc('Page.setDocumentContent',{frameId:frame,html},sessionId);
    await rpc('Emulation.setEmulatedMedia',{media:'print'},sessionId);
    const output = await rpc('Page.printToPDF',{
      landscape:false,displayHeaderFooter:false,printBackground:true,preferCSSPageSize:true,
      paperWidth:8.26772,paperHeight:11.6929,marginTop:0,marginBottom:0,marginLeft:0,marginRight:0,
    },sessionId);
    const pdf = Buffer.from(output.data ?? '', 'base64');
    if (pdf.subarray(0,5).toString() !== '%PDF-' || pdf.length < 800) throw new Error('PDF generation returned invalid bytes');
    return pdf;
  } finally {
    clearTimeout(watchdog);
    for (const p of waiting.values()) p.fail(new Error('Chrome session closed'));
    waiting.clear();
    try { socket?.close(); } catch {}
    child.kill();
    await rm(profile,{recursive:true,force:true,maxRetries:6,retryDelay:150}).catch(()=>{});
  }
}

export const PAGE_CSS = `
@page{size:A4;margin:0}
*{box-sizing:border-box}html,body{margin:0;background:#fff;color:#12141a}
.sheet{width:210mm;min-height:297mm;height:auto;padding:18mm 20mm 17mm;margin:0;overflow:visible;position:relative;break-after:page;page-break-after:always;font:11.3pt/1.45 'Times New Roman',Georgia,serif;background:white}
.sheet:last-child{break-after:auto;page-break-after:auto}
.sheet p{margin:0 0 7px;text-align:justify}.sheet .tight p{margin-bottom:6px}
.sheet h2{font:700 13pt 'Times New Roman',serif;text-align:center;margin:0 0 22px}
.sheet h3{font:700 12pt 'Times New Roman',serif;margin:10px 0 7px}
.sheet .party{margin:14px 0 18px}.sheet .party p{margin:0 0 7px}
.sheet .center{text-align:center}.sheet .indent{margin-left:22px}
.sheet .sectionline{display:grid;grid-template-columns:20px 1fr;gap:2px;align-items:baseline;margin:10px 0 3px}.sectionline>*{margin:0}
.sheet .para{margin-left:22px}.sheet .smallfont{font-size:11pt}
.page-footer{display:none}.var{background:none!important;color:inherit!important;padding:0!important;border:0!important}
.signatures{display:grid;grid-template-columns:1fr 1fr;gap:40px;margin:70px 0 0;text-align:center}
.signature-line{border-top:1px solid #222;padding-top:9px;font-size:12pt}
.signature-label{font:9pt Arial,sans-serif;color:#606976;margin-top:5px}
.sig-space{height:55px;display:flex;align-items:center;justify-content:center}
.docscan-signed-ink{display:block;max-width:95%;width:auto;height:50px;object-fit:contain}
.signbox-note{display:none}
.sheet:before{content:"NÁVRH · K PRÁVNÍMU OVĚŘENÍ";position:absolute;top:7mm;right:20mm;font:8.5pt Arial,sans-serif;letter-spacing:.09em;color:#a65f42}
/* Prominent TEST watermark for synthetic, unsigned-for-production demo sessions. */
.ds-demo .sheet:after{content:"TEST ONLY · NEPLATNÉ";position:absolute;left:18mm;right:18mm;top:46%;
 text-align:center;transform:rotate(-23deg);font:700 33pt Arial,sans-serif;color:rgba(185,48,48,.17);
 pointer-events:none;z-index:1}
.ds-approved .sheet:before{display:none}
`;

/** Number of pages in Chrome PDF; used to guard against layout drift during signing. */
export function pdfPageCount(pdf: Buffer): number {
  return (pdf.toString('latin1').match(/\/Type\s*\/Page\b/g) ?? []).length;
}
