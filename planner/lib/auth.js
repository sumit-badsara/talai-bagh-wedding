// One shared login, to keep strangers out. The name and password are set in the
// Vercel project as PLANNER_USERNAME and PLANNER_PASSWORD, never in this repo.
import { createHash, createHmac, scryptSync, timingSafeEqual } from 'node:crypto';
import { UserError } from './plan.js';

const COOKIE = 'planner';
const DAYS = 60;

const same = (a, b) => timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());

let cached;
function secret() {
  const name = (process.env.PLANNER_USERNAME ?? '').trim().toLowerCase();
  const password = process.env.PLANNER_PASSWORD ?? '';
  if (!name || !password) {
    throw new UserError("The shared login isn't set yet. In Vercel, add PLANNER_USERNAME and PLANNER_PASSWORD, then redeploy.", 503);
  }
  // Signing with a key made from the login means a new password signs everyone out.
  if (cached?.name !== name || cached.password !== password) {
    cached = { name, password, key: scryptSync(`${name}\n${password}`, 'wedding-planner', 32) };
  }
  return cached;
}

const sign = (until) => createHmac('sha256', secret().key).update(String(until)).digest('base64url');

export function checkLogin(name, password) {
  const login = secret();
  const nameOk = same(String(name ?? '').trim().toLowerCase(), login.name);
  const passwordOk = same(String(password ?? ''), login.password);
  return nameOk && passwordOk;
}

export function isSignedIn(request, now = Date.now()) {
  secret();
  const cookies = (request.headers.get('cookie') ?? '').split(/;\s*/);
  const value = cookies.find((cookie) => cookie.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1) ?? '';
  const [until, mac] = value.split('.');
  return Boolean(mac) && Number(until) > now && same(mac, sign(until));
}

const cookie = (request, value, seconds) =>
  `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${seconds}${new URL(request.url).protocol === 'https:' || process.env.VERCEL ? '; Secure' : ''}`;

export function signInCookie(request, now = Date.now()) {
  const until = now + DAYS * 864e5;
  return cookie(request, `${until}.${sign(until)}`, DAYS * 86400);
}

export const signOutCookie = (request) => cookie(request, '', 0);
