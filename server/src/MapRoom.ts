import { Room, type Client } from 'colyseus';
import { StateView, schema, t, type SchemaType } from '@colyseus/schema';
import {
  Buffs, CLASSES, CROWD_MAX, Character, Derived, ENDOW_SEC, ITEMS, type Element, elementMult, monsterElement, InvItem, JOB_CHANGE, MAGIC_SP_COST, MONSTERS, SKILLS, SPAWNS, SpawnDef, derive,
  STAT_KEYS, buffBlocks, buffStats, canUseSkill, debuffSec, isHealerBuff, HEALER_BUFF_SEC, type MonsterDef, type SkillDef, hitChance, monsterFlee, monsterHit, questCounts,
  skillHeal, skillPower, skillSp, skillStatMult, targetsGround, targetsMonster, castTime, skillCooldown, WAVE_FALL_MS, skillWaves, MONSTER_DAMAGE, RANGED_REACH, targetsPlayer, totalStats, outfitOf, MONSTER_SKILLS,
  VEND_SKILL, VEND_MAX_PRICE, VEND_MAX_TOTAL, vendSlots, mountOf,
} from '../../src/data/index.ts';
import { ARENA_SPAWNS, CASTLE_CRYSTAL, CASTLE_INNER, GameMap, WARP_TOWNS, getMap, standAt, walkable } from '../../src/game/maps.ts';
import { ARENA_MAP, CASTLE_MAP, EMPERIUM, PVP_DAMAGE, pvpOn, warNow, type PvpInfo, type PvpScore } from '../../src/game/pvp.ts';
import type { RewardShare, TradeOffer } from '../../src/services/store.ts';
import type { JoinOptions, Loaded, RankRow, ServerDb } from './db.ts';
import { Parties, type Party } from './party.ts';
import { Guilds } from './guild.ts';
import { BOT_COUNT, RoomBots, isBot, type BotHost, type BotPlayer } from './bots.ts';

const TICK_MS = 50;
/**
 * Bandwidth (Render bills outbound traffic): state goes out 10 times a second, not the default 20 (the browser
 * glides between updates anyway), and each player only gets the monsters near them (see updateViews).
 */
const PATCH_MS = 100;
/** A monster enters a player's view within VIEW_IN tiles and leaves it past VIEW_OUT (the gap stops flicker at the edge). */
const VIEW_IN = 30;
const VIEW_OUT = 35;
const VIEW_MS = 400;
/** Positions ride the wire as 16-bit numbers (0.004 tile steps) instead of 8-byte floats; maps are at most 128 tiles. */
const coord = () => t.quantized({ min: -8, max: 248 });
const TILE_PX = 32; // moveSpeed is in pixels/second at this tile size

export const PlayerState = schema({
  name: t.string(),
  cls: t.string(),
  level: t.number(),
  gender: t.string(),
  hair: t.number(),
  hairColor: t.number(),
  face: t.number(),
  head: t.string(), // equipped headgear item id, for drawing
  weapon: t.string(), // equipped weapon item id ('' = bare hands), for drawing
  ear: t.string(), // equipped headphones item id, for drawing
  glasses: t.string(), // equipped glasses item id, for drawing (2026-11-18)
  mount: t.string(), // the mount item they ride ('' = on foot), for drawing the vehicle (2026-11-18)
  body: t.string(), // equipped outfit item id (armor with a VRoid model, '' = none): the character's look
  x: coord(),
  y: coord(),
  hp: t.number(),
  maxHp: t.number(),
  sp: t.number(),
  maxSp: t.number(),
  dead: t.boolean(),
  sitting: t.boolean(),
  hidden: t.boolean(), // หนีไปกลับ PR: other players don't draw this one
  guild: t.string(), // guild name ('' = none), shown under the player's name
  shop: t.string(), // player shop title ('' = no shop open): the sign over their head
}, 'PlayerState');
export type PlayerState = SchemaType<typeof PlayerState>;

export const MonsterState = schema({
  key: t.string(),
  x: coord(),
  y: coord(),
  hp: t.number(),
  maxHp: t.number(),
  dead: t.boolean(),
}, 'MonsterState');
export type MonsterState = SchemaType<typeof MonsterState>;

export const MapState = schema({
  map: t.string(),
  players: t.map(PlayerState),
  // each player only receives the monsters near them (client.view, see updateViews)
  monsters: t.map(MonsterState).view(),
}, 'MapState');
export type MapState = SchemaType<typeof MapState>;

/** Server-only data about a connected player. */
type SeatBuff = {
  until: number;
  blocks?: number;
  /** % of monster damage hit back (จังหวะยก), % faster HP regen (ลูกส่ง), % of party members' damage taken over (Kick Drum) */
  reflectPct?: number;
  regenPct?: number;
  guardPct?: number;
  /** % faster SP regen (ทำนองผ่อนคลาย) */
  spRegenPct?: number;
  /** หนีไปกลับ PR */
  stealth?: boolean;
} & Buffs;

/** Buff key of an element converter on the weapon (one at a time). */
const ENDOW_KEY = (itemId: string) => `item:${itemId}`;

interface Seat {
  /** last อันดับผู้กล้า request (room clock ms) */
  rankAt?: number;
  client: Client;
  userId: string;
  char: Character;
  inv: InvItem[];
  derived: Derived;
  /** skill id -> buff; `blocks` = physical hits a shield buff still stops. */
  buffs: Map<string, SeatBuff>;
  cooldowns: Map<string, number>;
  lastAttack: number;
  lastMoveAt: number;
  lastChat: number;
  busy: boolean;
  trade?: Trade;
  /** A skill being cast (เสียงสูง): goes off when the timer fires unless the player moves first. */
  cast?: { id: string; sp: number; timer: { clear(): void } };
  /** PVP: when another player last hit them (no out-of-fight regen for a while), and who (for the kill). */
  pvpHitAt?: number;
  pvpHitBy?: string;
  /** May use the GM commands (@item): checked once against GM_USERS. */
  gm?: boolean;
  /** เปิดแผงขายของ: the stall they sit at, and a lock while one sale goes through the database */
  shop?: Shop;
  shopBusy?: boolean;
  /** On their mount (the ride button); only counts while a mount is worn. */
  riding?: boolean;
}

/** One kind of item in a player shop: `inv` is the seller's inventory row it comes out of. */
interface ShopItem {
  inv: string;
  item: string;
  qty: number;
  price: number;
  refine: number;
  cards: string[];
}

interface Shop {
  title: string;
  items: ShopItem[];
}

interface Trade {
  a: string; // sessionIds
  b: string;
  open: boolean; // both accepted the request
  offers: Record<string, TradeOffer>;
  locked: Record<string, boolean>;
  confirmed: Record<string, boolean>;
  /** a request nobody answers must not hold both players forever */
  expire?: { clear(): void };
}

/** Server-only data about a monster. */
interface Brain {
  spawn: SpawnDef;
  target: string | null; // sessionId
  lastAttack: number;
  wanderAt: number;
  wanderTo: { x: number; y: number } | null;
  damage: Map<string, number>; // sessionId -> damage dealt, for sharing rewards
  /** Palm muting: Def lowered by defDownPct % until defDownUntil; pulled monsters don't give up the chase until pulledUntil */
  defDownUntil?: number;
  defDownPct?: number;
  pulledUntil?: number;
  /** monster skills: when the next one may start, per-skill cooldowns, and the one being cast */
  skillAt?: number;
  skillCd?: Map<string, number>;
  casting?: { id: string; x: number; y: number; target: string; until: number };
  /** the DJ's 3 ช่า / โจ๊ะๆ (stun) and เบาๆสบายๆ (freeze): no moving, attacking or casting until then */
  stunUntil?: number;
}

/** รถแห่: a line of fire `len` tiles long through (x, y) along (px, py); monsters walking into it burn and are thrown back. */
interface FireWall {
  id: number;
  by: string;
  x: number;
  y: number;
  /** along the wall (unit) */
  px: number;
  py: number;
  len: number;
  until: number;
  roll: (m: MonsterState, b: Brain) => number;
  /** monster id -> when it was last burnt by this wall */
  hitAt: Map<string, number>;
}

/** บูทดีเจ: a circle on the ground; whoever stands in it is safe from melee physical hits until the blocks run out. */
interface Ward {
  id: number;
  x: number;
  y: number;
  r: number;
  blocks: number;
  until: number;
}

/** Where a character arrives after taking a portal (set by the room they left). */
/** Everyone online across all maps: the real players plus every bot (the user wants the bots counted). */
const onlineCount = () => Parties.onlineCount() + BOT_COUNT;

/** อันดับผู้กล้า: top 100 from the database, shared by every room and re-read at most once a minute. */
const RANK_LIMIT = 100;
let rankCache: { at: number; rows: RankRow[]; loading?: Promise<RankRow[]> } = { at: -Infinity, rows: [] };
async function rankingTop(): Promise<RankRow[]> {
  if (Date.now() - rankCache.at > 60000) {
    rankCache.loading ??= MapRoom.db.ranking(RANK_LIMIT).then((rows) => {
      rankCache = { at: Date.now(), rows };
      return rows;
    }).finally(() => { rankCache.loading = undefined; });
    await rankCache.loading;
  }
  return rankCache.rows.map((r) => ({ ...r }));
}

const arrivals = new Map<string, {
  map: string; x: number; y: number; at: number; hp?: number; sp?: number;
  /** an element converter still on the weapon: which item, and when it wears off (Date.now() ms) */
  endow?: { item: string; until: number };
  /** still on their mount */
  ride?: boolean;
}>();

/** Where a skill was aimed: a monster, a player, or just a spot. */
interface Aim {
  x: number;
  y: number;
  monster?: string;
  ally?: string;
  /** PVP: another player the skill is aimed at */
  foe?: string;
}

/** The 'skill' message every browser gets to draw a skill. `at` = ms after the message that the hit lands (waves). */
interface SkillFx {
  by: string;
  skill: string;
  x: number;
  y: number;
  target?: string;
  allies?: string[];
  fromX?: number;
  fromY?: number;
  dirX?: number;
  dirY?: number;
  bonus?: boolean;
  pulled?: string[];
  /** volleys of a 'waves' skill (the DJ's spells: one per level) */
  waves?: number;
  /** รถแห่ / บูทดีเจ: what was put on the ground (id, along-wall direction, how long, how many blocks) */
  ground?: { id: number; px?: number; py?: number; len?: number; r?: number; ms: number; blocks?: number };
  /** `p` with dmg > 0 = PVP damage on a player; dmg < 0 = a heal */
  hits: { m?: string; p?: string; dmg: number; at?: number }[];
}

const dist = (ax: number, ay: number, bx: number, by: number) => Math.hypot(ax - bx, ay - by);
const rand = (a: number, b: number) => a + Math.random() * (b - a);
const cleanText = (s: unknown, max: number) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/**
 * One map (town or field). The server owns monsters, combat, skills, HP, rewards and trades;
 * browsers only send intentions (move here, attack that, cast this, offer these items).
 */
export class MapRoom extends Room<{ state: MapState }> {
  static db: ServerDb;

  maxClients = 100;
  private map!: GameMap;
  private seats = new Map<string, Seat>();
  private brains = new Map<string, Brain>();
  private now = 0;
  /** Players can fight each other here right now (src/game/pvp.ts). */
  private pvp = false;
  /** ลานประลอง scoreboard, by character id. */
  private scores = new Map<string, PvpScore>();
  private scoresSent = '';
  private onlineSent = -1;
  /** bot players on this map (bots.ts): shops in town (the field hunters are off, see FIELD_HUNTERS) */
  private bots?: RoomBots;
  private walls: FireWall[] = [];
  private wards: Ward[] = [];
  private groundId = 0;

  onCreate(options: { map: string }) {
    this.map = getMap(options.map);
    this.state = new MapState();
    this.state.map = this.map.id;
    let n = 0;
    for (const s of SPAWNS.filter((sp) => sp.map === this.map.id)) {
      for (let i = 0; i < s.count; i++) {
        const id = `m${n++}`;
        const def = MONSTERS[s.monster];
        const spot = this.randomSpot(s);
        const m = new MonsterState();
        Object.assign(m, { key: s.monster, x: spot.x, y: spot.y, hp: def.hp, maxHp: def.hp, dead: false });
        this.state.monsters.set(id, m);
        this.brains.set(id, { spawn: s, target: null, lastAttack: 0, wanderAt: 0, wanderTo: null, damage: new Map() });
      }
    }
    if (this.map.id === CASTLE_MAP) {
      // the guild war crystal
      const def = MONSTERS[EMPERIUM];
      const { x, y } = CASTLE_CRYSTAL;
      const m = new MonsterState();
      Object.assign(m, { key: EMPERIUM, x, y, hp: def.hp, maxHp: def.hp, dead: false });
      this.state.monsters.set('emp', m);
      this.brains.set('emp', {
        spawn: { map: this.map.id, monster: EMPERIUM, count: 1, area: [x, y, x, y], respawnSec: 3 },
        target: null, lastAttack: 0, wanderAt: Infinity, wanderTo: null, damage: new Map(),
      });
    }
    this.pvp = pvpOn(this.map.id);
    if (!this.pvp) {
      this.bots = new RoomBots({
        map: this.map,
        players: this.state.players as unknown as BotHost['players'],
        monsters: this.state.monsters,
        brains: this.brains,
        newPlayer: () => new PlayerState() as unknown as BotPlayer,
        isPlayer: (sid) => this.seats.has(sid),
        broadcast: (type, msg) => this.broadcast(type, msg),
        damageMonster: (id, amount, by) => {
          const m = this.state.monsters.get(id);
          const b = this.brains.get(id);
          if (m && b) this.damageMonster(id, m, b, by, amount);
        },
      });
    }

    this.onMessage('move', (c, msg: { x: number; y: number }) => this.onMove(c, msg));
    this.onMessage('attack', (c, msg: { id: string }) => this.onAttack(c, msg));
    this.onMessage('skill', (c, msg: { id: string; target?: string; gx?: number; gy?: number }) => this.onSkill(c, msg));
    this.onMessage('sit', (c) => this.onSit(c));
    this.onMessage('ride', (c, msg: { on?: boolean }) => this.onRide(c, msg));
    this.onMessage('heal', (c) => this.onHeal(c));
    this.onMessage('warp', (c) => this.onWarp(c));
    this.onMessage('npcWarp', (c, msg: { to: string }) => this.onNpcWarp(c, msg));
    this.onMessage('useItem', (c, msg: { invId: string }) => this.onUseItem(c, msg));
    this.onMessage('respawn', (c) => this.onRespawn(c));
    this.onMessage('refresh', (c, msg: JoinOptions) => this.onRefresh(c, msg));
    this.onMessage('chat', (c, msg: { text: string }) => this.onChat(c, msg));
    this.onMessage('tradeRequest', (c, msg: { to: string }) => this.onTradeRequest(c, msg));
    this.onMessage('tradeRespond', (c, msg: { accept: boolean }) => this.onTradeRespond(c, msg));
    this.onMessage('tradeOffer', (c, msg: TradeOffer) => this.onTradeOffer(c, msg));
    this.onMessage('tradeLock', (c) => this.onTradeLock(c));
    this.onMessage('tradeConfirm', (c) => this.onTradeConfirm(c));
    this.onMessage('tradeCancel', (c) => this.cancelTrade(this.seats.get(c.sessionId)?.trade, 'ยกเลิกการแลกเปลี่ยน'));
    // player shops (เปิดแผงขายของ): `to` is the seller's session id
    this.onMessage('shopOpen', (c, msg: { title?: string; items?: { inv: string; qty: number; price: number }[] }) => this.onShopOpen(c, msg));
    this.onMessage('shopClose', (c) => {
      if (this.seats.get(c.sessionId)?.shop) this.closeShop(c.sessionId, 'ปิดร้านแล้ว');
      else c.send('shopMine', { sid: c.sessionId, open: false }); // the browser thought one was open (after a reconnect)
    });
    this.onMessage('shopView', (c, msg: { to: string }) => this.onShopView(c, msg));
    this.onMessage('shopBuy', (c, msg: { to: string; inv: string; qty: number }) => this.onShopBuy(c, msg));
    // parties (see party.ts): `to` is a session id in this room, `id` a character id
    this.onMessage('partyGet', (c) => this.party(c, (me) => Parties.refresh(me)));
    this.onMessage('partyCreate', (c, msg: { name?: string }) => this.party(c, (me) => Parties.create(me, msg?.name)));
    this.onMessage('partyInvite', (c, msg: { to?: string; name?: string }) => this.party(c, (me) => {
      if (isBot(msg?.to)) throw new Error(`${this.bots?.name(msg.to!) || 'ผู้เล่นคนนี้'} ยังไม่สะดวกเข้าปาร์ตี้ตอนนี้`);
      const charId = msg?.to ? this.seats.get(msg.to)?.char.id : undefined;
      if (msg?.to && !charId) throw new Error('ผู้เล่นคนนี้ออกไปแล้ว');
      Parties.invite(me, { charId, name: msg?.name });
    }));
    this.onMessage('partyRespond', (c, msg: { accept: boolean }) => this.party(c, (me) => Parties.respond(me, !!msg?.accept)));
    this.onMessage('partyLeave', (c) => this.party(c, (me) => Parties.leave(me)));
    this.onMessage('partyKick', (c, msg: { id: string }) => this.party(c, (me) => Parties.kick(me, msg?.id)));
    this.onMessage('partyLeader', (c, msg: { id: string }) => this.party(c, (me) => Parties.setLeader(me, msg?.id)));
    // guilds (see guild.ts): same shape as the party messages
    this.onMessage('guildGet', (c) => this.guild(c, (me) => Guilds.refresh(me)));
    this.onMessage('guildCreate', (c, msg: { name?: string }) => this.guild(c, (me) => this.createGuild(c, me, msg?.name)));
    this.onMessage('guildInvite', (c, msg: { to?: string; name?: string }) => this.guild(c, (me) => {
      if (isBot(msg?.to)) throw new Error(`${this.bots?.name(msg.to!) || 'ผู้เล่นคนนี้'} มีกิลด์ในใจอยู่แล้ว`);
      const charId = msg?.to ? this.seats.get(msg.to)?.char.id : undefined;
      if (msg?.to && !charId) throw new Error('ผู้เล่นคนนี้ออกไปแล้ว');
      Guilds.invite(me, { charId, name: msg?.name });
    }));
    this.onMessage('guildRespond', (c, msg: { accept: boolean }) => this.guild(c, (me) => Guilds.respond(me, !!msg?.accept)));
    this.onMessage('guildLeave', (c) => this.guild(c, (me) => Guilds.leave(me)));
    this.onMessage('guildKick', (c, msg: { id: string }) => this.guild(c, (me) => Guilds.kick(me, msg?.id)));
    this.onMessage('guildLeader', (c, msg: { id: string }) => this.guild(c, (me) => Guilds.setLeader(me, msg?.id)));
    // the arena keeper and the castle herald in town
    this.onMessage('npcGo', (c, msg: { to: string }) => this.onNpcGo(c, msg));
    this.onMessage('castleInfo', (c) => c.send('castleInfo', Guilds.castleInfo()));
    // the minimap's player count and the อันดับผู้กล้า window
    this.onMessage('ranking', (c) => this.onRanking(c));

    this.setSimulationInterval((dt) => this.tick(dt), TICK_MS);
    this.setPatchRate(PATCH_MS);
    this.clock.setInterval(() => this.updateViews(), VIEW_MS);
    this.clock.setInterval(() => this.regen(), 2000);
    this.clock.setInterval(() => this.saveAll(), 30000);
    this.clock.setInterval(() => this.sendOnline(), 5000);
    if (this.map.id === CASTLE_MAP) this.clock.setInterval(() => this.warTick(), 1000);
  }

  async onAuth(_client: Client, options: JoinOptions) {
    if (!options?.charId) throw new Error('missing character');
    await Guilds.ready(); // the name tags and who may fight whom need the guilds
    const t0 = Date.now();
    const loaded = await MapRoom.db.load(options);
    console.log(`join ${this.map.id}: loaded character in ${Date.now() - t0} ms`);
    return loaded;
  }

  onJoin(client: Client, _options: JoinOptions, auth: Loaded) {
    // the same character logged in twice: drop the older connection
    for (const s of this.seats.values()) if (s.char.id === auth.char.id) s.client.leave();

    const c = auth.char;
    const seat: Seat = {
      client, userId: auth.userId, char: c, inv: auth.inv, derived: derive(c, auth.inv), buffs: new Map(),
      cooldowns: new Map(), lastAttack: 0, lastMoveAt: this.now, lastChat: 0, busy: false,
    };
    let { x, y } = this.map.spawn;
    let carry: { hp?: number; sp?: number; endow?: { item: string; until: number }; ride?: boolean } = {};
    const arrival = arrivals.get(c.id);
    if (arrival && arrival.map === this.map.id && Date.now() - arrival.at < 60000) {
      ({ x, y } = standAt(this.map, arrival.x, arrival.y));
      carry = arrival;
      arrivals.delete(c.id);
    } else if (c.map === this.map.id) ({ x, y } = standAt(this.map, c.pos_x, c.pos_y));
    const p = new PlayerState();
    Object.assign(p, {
      name: c.name, cls: c.cls, level: c.level, gender: c.gender, hair: c.hair, hairColor: c.hair_color, face: c.face,
      head: '', weapon: '', ear: '', glasses: '', mount: '', body: '', hidden: false, guild: Guilds.nameOf(c.id), shop: '', x, y, maxHp: seat.derived.maxHp, maxSp: seat.derived.maxSp,
      hp: (carry.hp ?? c.hp) > 0 ? Math.min(carry.hp ?? c.hp, seat.derived.maxHp) : seat.derived.maxHp,
      sp: (carry.sp ?? c.sp) >= 0 ? Math.min(carry.sp ?? c.sp, seat.derived.maxSp) : seat.derived.maxSp,
      dead: false, sitting: false,
    });
    this.state.players.set(client.sessionId, p);
    this.seats.set(client.sessionId, seat);
    // the monster list itself is always sent (even empty, as in town: the browser expects it), then only its near monsters
    client.view = new StateView();
    client.view.add(this.state.monsters);
    this.updateView(client, p);
    if (carry.endow && carry.endow.until > Date.now() && ITEMS[carry.endow.item]?.endow) {
      const left = carry.endow.until - Date.now();
      seat.buffs.set(ENDOW_KEY(carry.endow.item), { until: this.now + left, endow: ITEMS[carry.endow.item].endow });
      client.send('buff', { skill: ENDOW_KEY(carry.endow.item), seconds: left / 1000 });
    }
    if (carry.ride) seat.riding = true;
    this.applyDerived(seat, p);
    client.send('welcome', { map: this.map.id, x, y });
    Parties.online({
      charId: c.id, sessionId: client.sessionId, roomId: this.roomId, map: this.map.id, client,
      info: () => ({ name: seat.char.name, cls: seat.char.cls, level: seat.char.level, hp: p.hp, maxHp: p.maxHp, sp: p.sp, maxSp: p.maxSp, dead: p.dead }),
    });
    Guilds.online({
      charId: c.id, userId: auth.userId, sessionId: client.sessionId, roomId: this.roomId, map: this.map.id, client,
      info: () => ({ name: seat.char.name, cls: seat.char.cls, level: seat.char.level }),
      setGuild: (name) => {
        const me = this.state.players.get(client.sessionId);
        if (me) me.guild = name;
      },
      resync: () => {
        if (this.seats.get(client.sessionId) === seat) this.resync(seat).catch(() => {});
      },
    });
    client.send('online', { n: onlineCount() });
    client.send('pvp', this.pvpInfo());
    if (this.map.id === ARENA_MAP) client.send('pvpScore', this.topScores());
    this.broadcast('system', { text: `${c.name} เข้ามาใน${this.map.name}` }, { except: client });
  }

  async onLeave(client: Client) {
    const seat = this.seats.get(client.sessionId);
    seat?.cast?.timer.clear();
    const p = this.state.players.get(client.sessionId);
    this.cancelTrade(seat?.trade, 'อีกฝ่ายออกจากแผนที่');
    if (seat) Parties.offline(seat.char.id, client.sessionId);
    if (seat) Guilds.offline(seat.char.id, client.sessionId);
    this.seats.delete(client.sessionId);
    this.state.players.delete(client.sessionId);
    for (const b of this.brains.values()) {
      if (b.target === client.sessionId) b.target = null;
      b.damage.delete(client.sessionId);
    }
    // a portal already saved the new map; don't overwrite it
    if (seat && p && !arrivals.has(seat.char.id)) await this.save(seat, p).catch((e) => console.warn('save failed', e.message));
  }

  /** Bandwidth: each player gets the monsters within VIEW_IN tiles; ones that wander past VIEW_OUT drop out of their state. */
  private updateViews() {
    for (const [sid, seat] of this.seats) {
      const p = this.state.players.get(sid);
      if (p) this.updateView(seat.client, p);
    }
  }

  private updateView(client: Client, p: PlayerState) {
    const view = client.view;
    if (!view) return;
    this.state.monsters.forEach((m) => {
      const d = dist(m.x, m.y, p.x, p.y);
      const has = view.has(m);
      if (!has && d <= VIEW_IN) view.add(m);
      else if (has && d > VIEW_OUT) view.remove(m);
    });
  }

  /** Everyone online across all maps; only sent when the number changed. */
  private sendOnline() {
    const n = onlineCount();
    if (n === this.onlineSent) return;
    this.onlineSent = n;
    this.broadcast('online', { n });
  }

  private async onRanking(c: Client) {
    const seat = this.seats.get(c.sessionId);
    if (!seat) return;
    if (this.now - (seat.rankAt ?? -Infinity) < 3000) return; // spam guard
    seat.rankAt = this.now;
    try {
      const rows = await rankingTop();
      // what the database has can be a few seconds behind the people playing right now
      for (const s of this.seats.values()) {
        const r = rows.find((x) => x.id === s.char.id);
        if (r) Object.assign(r, { level: s.char.level, job_level: s.char.job_level, exp: s.char.exp });
      }
      rows.sort((a, b) => b.level - a.level || b.exp - a.exp || b.job_level - a.job_level || a.name.localeCompare(b.name));
      c.send('ranking', {
        online: onlineCount(),
        me: seat.char.id,
        rows: rows.map((r) => ({
          id: r.id, name: r.name, cls: r.cls, level: r.level, job: r.job_level,
          guild: Guilds.nameOf(r.id), online: Parties.isOnline(r.id),
        })),
      });
    } catch (e) {
      c.send('ranking', { error: (e as Error).message || 'โหลดอันดับไม่สำเร็จ' });
    }
  }

  async onDispose() {
    await this.saveAll();
  }

  // ------------------------------------------------------------ movement, npcs, items

  private onMove(c: Client, msg: { x: number; y: number }) {
    const p = this.state.players.get(c.sessionId);
    const seat = this.seats.get(c.sessionId);
    if (!p || !seat || p.dead || typeof msg?.x !== 'number' || typeof msg?.y !== 'number') return;
    const elapsed = Math.max(0.05, (this.now - seat.lastMoveAt) / 1000);
    const maxStep = (seat.derived.moveSpeed / TILE_PX) * elapsed * 1.5 + 0.75;
    if (dist(p.x, p.y, msg.x, msg.y) > maxStep || !walkable(this.map, msg.x, msg.y)) {
      c.send('correct', { x: p.x, y: p.y }); // too fast or into a wall
      return;
    }
    seat.lastMoveAt = this.now;
    if (seat.cast && dist(p.x, p.y, msg.x, msg.y) > 0.05) this.cancelCast(c.sessionId, seat, p);
    if (seat.shop && dist(p.x, p.y, msg.x, msg.y) > 0.05) this.closeShop(c.sessionId, 'เดินออกจากร้าน ปิดร้านแล้ว');
    p.x = msg.x;
    p.y = msg.y;
    p.sitting = !!seat.shop; // a shopkeeper stays seated at the stall
  }

  /** Moving breaks a cast: the SP comes back and the skill can be used again straight away. */
  private cancelCast(sid: string, seat: Seat, p: PlayerState) {
    const cast = seat.cast;
    if (!cast) return;
    cast.timer.clear();
    seat.cast = undefined;
    seat.cooldowns.delete(cast.id);
    p.sp = Math.min(p.maxSp, p.sp + cast.sp);
    this.broadcast('castEnd', { by: sid, skill: cast.id, done: false });
  }

  private onSit(c: Client) {
    const p = this.state.players.get(c.sessionId);
    const seat = this.seats.get(c.sessionId);
    if (seat?.shop) return this.closeShop(c.sessionId, 'ลุกขึ้นยืน ปิดร้านแล้ว');
    if (!p || p.dead) return;
    // sitting down gets off the mount first
    if (seat?.riding && !p.sitting) {
      seat.riding = false;
      this.applyDerived(seat, p);
    }
    p.sitting = !p.sitting;
  }

  /** The ride button: get on / off the worn mount (faster walking, see RIDE_SPEED). */
  private onRide(c: Client, msg: { on?: boolean }) {
    const p = this.state.players.get(c.sessionId);
    const seat = this.seats.get(c.sessionId);
    if (!p || !seat || p.dead) return;
    const want = typeof msg?.on === 'boolean' ? msg.on : !seat.riding;
    if (want && !mountOf(seat.inv)) {
      c.send('system', { text: 'ยังไม่ได้สวมพาหนะ (ช่องพาหนะในหน้าต่าง Equipment)' });
      return;
    }
    if (want && seat.shop) return;
    seat.riding = want;
    if (want) p.sitting = false;
    this.applyDerived(seat, p);
  }

  private onHeal(c: Client) {
    const p = this.state.players.get(c.sessionId);
    const healer = this.map.npcs.find((n) => n.id === 'healer');
    if (!p || p.dead || !healer || dist(p.x, p.y, healer.x + 0.5, healer.y + 0.5) > 2.5) return;
    // ครูเพลงใจดี also hands out every buff skill in the game, each at its max level
    const seat = this.seats.get(c.sessionId);
    if (seat) {
      for (const [id, skill] of Object.entries(SKILLS)) {
        if (!isHealerBuff(skill)) continue;
        const b = this.buffFor(skill, skill.maxLevel, HEALER_BUFF_SEC);
        seat.buffs.set(id, b);
        c.send('buff', { skill: id, seconds: HEALER_BUFF_SEC, blocks: b.blocks || undefined, from: 'healer' });
      }
      this.applyDerived(seat, p);
    }
    p.hp = p.maxHp;
    p.sp = p.maxSp;
    c.send('healed', {});
  }

  private async onWarp(c: Client) {
    const p = this.state.players.get(c.sessionId);
    const seat = this.seats.get(c.sessionId);
    const portal = p && this.map.portals.find((pt) => dist(p.x, p.y, pt.x + 0.5, pt.y + 0.5) < 1.6);
    if (!p || !seat || p.dead || !portal) return;
    this.cancelTrade(seat.trade, 'อีกฝ่ายออกจากแผนที่');
    // the next room gets hp/sp from here, so the player doesn't wait for the database save
    arrivals.set(seat.char.id, { map: portal.to, x: portal.toX, y: portal.toY, at: Date.now(), hp: p.hp, sp: p.sp, endow: this.endowOf(seat), ride: seat.riding });
    c.send('warp', { map: portal.to });
    MapRoom.db
      .saveState(seat.userId, seat.char.id, { hp: p.hp, sp: p.sp, map: portal.to, x: portal.toX, y: portal.toY })
      .catch((e) => console.warn('warp save failed', e.message));
  }

  /** บูรพา's paid warp to another town: the fare comes off in the same database call that moves the character. */
  private async onNpcWarp(c: Client, msg: { to: string }) {
    const p = this.state.players.get(c.sessionId);
    const seat = this.seats.get(c.sessionId);
    // บูรพา stands in towns and beside every gate: the nearest one
    const npc = p && this.map.npcs.filter((n) => n.id === 'warper')
      .sort((a, b) => dist(p.x, p.y, a.x + 0.5, a.y + 0.5) - dist(p.x, p.y, b.x + 0.5, b.y + 0.5))[0];
    const dest = WARP_TOWNS.find((t) => t.map === msg?.to);
    if (!p || !seat || p.dead || seat.busy || !npc || !dest || dest.map === this.map.id) return;
    if (dist(p.x, p.y, npc.x + 0.5, npc.y + 0.5) > 3) return c.send('error', { text: 'เดินเข้าไปใกล้บูรพาก่อน' });
    if (seat.char.zeny < dest.cost) return c.send('error', { text: `Zeny ไม่พอ (ค่าวาร์ป ${dest.cost.toLocaleString()} z)` });
    seat.busy = true;
    this.cancelTrade(seat.trade, 'อีกฝ่ายวาร์ปออกไปแล้ว');
    try {
      const to = getMap(dest.map).spawn;
      seat.char = await MapRoom.db.payWarp(seat.userId, seat.char.id, dest.cost, { hp: p.hp, sp: p.sp, map: dest.map, x: to.x, y: to.y });
      arrivals.set(seat.char.id, { map: dest.map, x: to.x, y: to.y, at: Date.now(), hp: p.hp, sp: p.sp, endow: this.endowOf(seat), ride: seat.riding });
      c.send('sync', { character: seat.char, inventory: seat.inv });
      c.send('warp', { map: dest.map });
    } catch (e) {
      c.send('error', { text: (e as Error).message });
    } finally {
      seat.busy = false;
    }
  }

  private async onUseItem(c: Client, msg: { invId: string }) {
    const p = this.state.players.get(c.sessionId);
    const seat = this.seats.get(c.sessionId);
    if (!p || !seat || p.dead || seat.busy) return;
    // ปีกผีเสื้อ: look first, so a bad place doesn't use the wing up
    const want = seat.inv.find((i) => i.id === String(msg?.invId));
    if (want && ITEMS[want.item_id]?.warp) {
      if (this.pvp) return c.send('error', { text: 'ใช้ปีกผีเสื้อในลานประลองหรือปราสาทไม่ได้' });
      if (seat.shop) return c.send('error', { text: 'กำลังเปิดร้านอยู่ ปิดร้านก่อนจึงจะใช้ได้' });
    }
    seat.busy = true;
    try {
      const itemId = await MapRoom.db.useItem(seat.userId, seat.char.id, String(msg?.invId));
      const it = ITEMS[itemId];
      if (it.warp) {
        const to = await MapRoom.db.savePoint(seat.userId, seat.char.id);
        this.cancelTrade(seat.trade, 'อีกฝ่ายหายไป');
        await this.resync(seat);
        if (to.map === this.map.id) {
          // the save point is on this map: just jump there
          Object.assign(p, { x: to.x, y: to.y, sitting: false });
          seat.lastMoveAt = this.now;
          c.send('correct', { x: p.x, y: p.y });
        } else {
          arrivals.set(seat.char.id, { map: to.map, x: to.x, y: to.y, at: Date.now(), hp: p.hp, sp: p.sp, endow: this.endowOf(seat), ride: seat.riding });
          await MapRoom.db.saveState(seat.userId, seat.char.id, { hp: p.hp, sp: p.sp, map: to.map, x: to.x, y: to.y });
          c.send('warp', { map: to.map });
        }
        return;
      }
      p.hp = Math.min(p.maxHp, p.hp + (it.heal ?? 0));
      p.sp = Math.min(p.maxSp, p.sp + (it.sp ?? 0));
      if (it.endow) {
        // an element converter: replaces any other one on the weapon
        for (const k of [...seat.buffs.keys()]) {
          if (seat.buffs.get(k)!.endow) {
            seat.buffs.delete(k);
            c.send('buff', { skill: k, seconds: 0 });
          }
        }
        seat.buffs.set(ENDOW_KEY(itemId), { until: this.now + ENDOW_SEC * 1000, endow: it.endow });
        c.send('buff', { skill: ENDOW_KEY(itemId), seconds: ENDOW_SEC });
      }
      await this.resync(seat);
      this.broadcast('fx', { kind: 'potion', to: c.sessionId, item: itemId });
    } catch (e) {
      c.send('error', { text: (e as Error).message });
    } finally {
      seat.busy = false;
    }
  }

  private async onRespawn(c: Client) {
    const p = this.state.players.get(c.sessionId);
    const seat = this.seats.get(c.sessionId);
    if (!p || !seat || !p.dead || seat.busy) return;
    if (this.map.id === ARENA_MAP || this.map.id === CASTLE_MAP) {
      // PVP maps: no EXP lost, get up again right here (the castle: its holders in the throne court, the rest at the gate)
      const at = this.pvpSpawn(seat);
      Object.assign(p, { dead: false, sitting: false, x: at.x, y: at.y, hp: p.maxHp, sp: Math.max(p.sp, Math.ceil(p.maxSp / 2)) });
      seat.lastMoveAt = this.now;
      c.send('correct', { x: p.x, y: p.y });
      return;
    }
    seat.busy = true;
    try {
      seat.char = await MapRoom.db.onDeath(seat.userId, seat.char.id);
      const half = { hp: Math.ceil(p.maxHp / 2), sp: Math.ceil(p.maxSp / 2) };
      await this.resync(seat);
      if (this.map.id === seat.char.map) {
        Object.assign(p, { dead: false, ...standAt(this.map, seat.char.pos_x, seat.char.pos_y), ...half });
        c.send('correct', { x: p.x, y: p.y });
      } else {
        // revive in town: send the player there
        arrivals.set(seat.char.id, { map: seat.char.map, x: seat.char.pos_x, y: seat.char.pos_y, at: Date.now(), ...half });
        await MapRoom.db.saveState(seat.userId, seat.char.id, { ...half, map: seat.char.map, x: seat.char.pos_x, y: seat.char.pos_y });
        c.send('warp', { map: seat.char.map });
      }
    } catch (e) {
      c.send('error', { text: (e as Error).message });
    } finally {
      seat.busy = false;
    }
  }

  /** The browser changed stats/skills/equipment/inventory through the menus: reload them. */
  private async onRefresh(c: Client, msg: JoinOptions) {
    const seat = this.seats.get(c.sessionId);
    const p = this.state.players.get(c.sessionId);
    if (!seat || !p) return;
    try {
      const { char, inv } = await MapRoom.db.reload(seat.userId, seat.char.id, msg);
      seat.char = char;
      seat.inv = inv;
      this.applyDerived(seat, p);
      if (seat.trade) this.cancelTrade(seat.trade, 'กระเป๋าเปลี่ยน ยกเลิกการแลกเปลี่ยน');
      this.fitShop(c.sessionId, seat);
    } catch (e) {
      c.send('error', { text: (e as Error).message });
    }
  }

  private onChat(c: Client, msg: { text: string }) {
    const seat = this.seats.get(c.sessionId);
    const text = cleanText(msg?.text, 120);
    if (!seat || !text || this.now - seat.lastChat < 700) return;
    seat.lastChat = this.now;
    const guild = /^(?:\/g(?:\s+|$)|\$\s*)/i.exec(text);
    if (guild) {
      const said = text.slice(guild[0].length).trim();
      if (said) this.guild(c, (me) => Guilds.chat(me, said));
      return;
    }
    if (/^@item\b/i.test(text)) {
      void this.gmItem(c, seat, text);
      return;
    }
    const party = /^(?:\/p(?:\s+|$)|%\s*)/i.exec(text);
    if (party) {
      const said = text.slice(party[0].length).trim();
      if (said) this.party(c, (me) => Parties.chat(me, said));
      return;
    }
    this.broadcast('chat', { id: c.sessionId, name: seat.char.name, text });
  }

  /**
   * GM command (2026-11-18, the owner's request): "@item <item id> [count]" puts items straight into the bag.
   * Only for the accounts in GM_USERS (login usernames, comma separated; default the game owner's ekawit1990).
   * Nobody else sees the line; anyone else just gets told it isn't allowed.
   */
  private async gmItem(c: Client, seat: Seat, text: string) {
    const gms = (process.env.GM_USERS ?? 'ekawit1990').split(',').map((u) => u.trim().toLowerCase()).filter(Boolean);
    seat.gm ??= gms.includes((await MapRoom.db.username(seat.userId).catch(() => null)) ?? '');
    if (!seat.gm) {
      c.send('system', { text: 'คำสั่ง @item ใช้ได้เฉพาะผู้ดูแลเกม' });
      return;
    }
    const [, id, n] = /^@item\s+(\S+)(?:\s+(\d+))?/i.exec(text) ?? [];
    const item = id && (ITEMS[id] ? id : Object.keys(ITEMS).find((k) => k.toLowerCase() === id.toLowerCase()));
    if (!item) {
      c.send('system', { text: id ? `ไม่มีไอเท็ม id "${id}"` : 'วิธีใช้: @item <id ไอเท็ม> [จำนวน] เช่น @item card_tiger_king 1' });
      return;
    }
    const qty = Math.max(1, Math.min(100, Number(n) || 1));
    try {
      const r = await MapRoom.db.grantReward(seat.userId, seat.char.id, { exp: 0, jobExp: 0, zeny: 0, items: Array(qty).fill(item), quest: false });
      seat.char = { ...r.character };
      seat.inv = (await MapRoom.db.reload(seat.userId, seat.char.id)).inv;
      const p = this.state.players.get(c.sessionId);
      if (p) this.applyDerived(seat, p);
      c.send('sync', { character: seat.char, inventory: seat.inv });
      c.send('system', { text: `✨ เสก ${ITEMS[item].name} x${qty} เข้ากระเป๋าแล้ว` });
    } catch (e) {
      c.send('error', { text: `เสกไอเท็มไม่ได้: ${(e as Error).message}` });
    }
  }

  // ------------------------------------------------------------ combat

  private onAttack(c: Client, msg: { id: string }) {
    const p = this.state.players.get(c.sessionId);
    const seat = this.seats.get(c.sessionId);
    const m = this.state.monsters.get(msg?.id);
    const brain = this.brains.get(msg?.id);
    if (seat?.shop) return c.send('error', { text: 'กำลังเปิดร้านอยู่ ปิดร้านก่อนจึงจะโจมตีได้' });
    if (p && seat && !m && this.state.players.has(msg?.id)) return this.pvpAttack(c, seat, p, msg.id);
    if (!p || !seat || !m || !brain || p.dead || m.dead || seat.cast) return;
    if (this.now - seat.lastAttack < seat.derived.attackDelay * 0.9) return;
    const cls = CLASSES[seat.char.cls];
    const def = MONSTERS[m.key];
    if (def.structure && !this.mayHit(c.sessionId, m)) return this.crystalRefusal(c, seat);
    if (dist(p.x, p.y, m.x, m.y) > cls.range + def.size * 0.3 + 0.8) return;
    seat.lastAttack = this.now;
    p.sitting = false;
    this.unhide(c.sessionId, seat, p); // attacking gives a hidden drummer away

    if (Math.random() > hitChance(seat.derived.hit, monsterFlee(def))) {
      this.engage(brain, c.sessionId);
      this.broadcast('hit', { by: c.sessionId, m: msg.id, dmg: 0, crit: false });
      return;
    }
    let dmg: number;
    if (cls.attackType === 'magic' && p.sp >= MAGIC_SP_COST) {
      p.sp -= MAGIC_SP_COST;
      dmg = seat.derived.matk * rand(0.95, 1.15) - this.monsterDef(brain, def) / 2;
    } else {
      dmg = seat.derived.atk * rand(0.9, 1.1) - this.monsterDef(brain, def);
    }
    const crit = Math.random() < seat.derived.crit / 100;
    if (crit) dmg = dmg * 1.4 + this.monsterDef(brain, def); // crits ignore defense, like RO
    const mult = this.elementVs(seat.derived.atkElement, def);
    const amount = mult === 0 ? 0 : Math.max(1, Math.round(dmg * mult));
    this.broadcast('hit', { by: c.sessionId, m: msg.id, dmg: amount, crit, el: this.elTag(mult) });
    if (amount > 0) this.damageMonster(msg.id, m, brain, c.sessionId, amount);
    else this.engage(brain, c.sessionId);
  }

  private onSkill(c: Client, msg: { id: string; target?: string; gx?: number; gy?: number }) {
    const p = this.state.players.get(c.sessionId);
    const seat = this.seats.get(c.sessionId);
    const skill = SKILLS[msg?.id];
    if (!p || !seat || !skill || p.dead || seat.cast) return;
    const lv = seat.char.skills?.[msg.id] ?? 0;
    if (!canUseSkill(skill, seat.char.cls) || lv < 1 || skill.type === 'passive' || skill.type === 'vend') return;
    if (seat.shop) return c.send('error', { text: 'กำลังเปิดร้านอยู่ ปิดร้านก่อนจึงจะใช้สกิลได้' });
    if ((seat.cooldowns.get(msg.id) ?? 0) > this.now) return;
    const sp = skillSp(skill, lv);
    if (p.sp < sp) return c.send('error', { text: 'SP ไม่พอ' });

    // find and validate the target
    const aim: Aim = { x: p.x, y: p.y };
    if (targetsGround(skill)) {
      // รถแห่ / บูทดีเจ: a spot on the ground, pulled in to the skill's range (a wall too close goes one tile out)
      const gx = Number(msg.gx);
      const gy = Number(msg.gy);
      if (!Number.isFinite(gx) || !Number.isFinite(gy)) return;
      const d = dist(p.x, p.y, gx, gy);
      const reach = skill.range ?? 1;
      const k = d > reach ? reach / d : 1;
      const out = d < 1 && skill.type === 'wall'; // a wall needs a direction; a circle can go right under you
      const dx = out ? 1 : (gx - p.x) * k;
      const dy = out ? 0 : (gy - p.y) * k;
      Object.assign(aim, { x: Math.min(Math.max(p.x + dx, 0), this.map.w - 0.5), y: Math.min(Math.max(p.y + dy, 0), this.map.h - 0.5) });
      if (skill.type === 'aoe') {
        // an area spell sits on the tile grid: an even 4x4 is centred on a grid corner
        aim.x = Math.round(aim.x);
        aim.y = Math.round(aim.y);
      } else if (skill.type === 'single') {
        // เปิดเพลงให้สาว: the monster standing nearest the spot you clicked
        let best = '';
        let bd = 2.5;
        this.state.monsters.forEach((m, mid) => {
          const d = dist(aim.x, aim.y, m.x, m.y);
          if (!m.dead && d < bd && !(MONSTERS[m.key].structure && !this.mayHit(c.sessionId, m))) { bd = d; best = mid; }
        });
        if (!best) return c.send('error', { text: 'ไม่มีมอนสเตอร์ตรงจุดที่คลิก' });
        const m = this.state.monsters.get(best)!;
        Object.assign(aim, { monster: best, x: m.x, y: m.y });
      }
    } else if (targetsMonster(skill) && this.state.players.has(msg.target ?? '')) {
      // PVP: an attack skill on another player
      const f = this.state.players.get(msg.target!)!;
      if (!this.hostile(c.sessionId, msg.target!)) return c.send('error', { text: this.pvp ? 'ตีคนในปาร์ตี้/กิลด์เดียวกันไม่ได้' : 'ที่นี่ตีผู้เล่นไม่ได้' });
      if (dist(p.x, p.y, f.x, f.y) > (skill.range ?? 1) + 0.3 + 0.8) return;
      Object.assign(aim, { foe: msg.target, x: f.x, y: f.y });
    } else if (targetsMonster(skill)) {
      const m = this.state.monsters.get(msg.target ?? '');
      if (!m || m.dead) return;
      if (MONSTERS[m.key].structure && !this.mayHit(c.sessionId, m)) return this.crystalRefusal(c, seat);
      if (dist(p.x, p.y, m.x, m.y) > (skill.range ?? 1) + MONSTERS[m.key].size * 0.3 + 0.8) return;
      Object.assign(aim, { monster: msg.target, x: m.x, y: m.y });
    } else if (skill.type === 'revive') {
      // ชุบชีวิต: only someone who is down
      const a = this.state.players.get(msg.target ?? '');
      if (!a || !a.dead) return c.send('error', { text: 'เลือกเพื่อนที่หมดสติ' });
      if (dist(p.x, p.y, a.x, a.y) > (skill.range ?? 1) + 0.8) return;
      Object.assign(aim, { ally: msg.target, x: a.x, y: a.y });
    } else if (targetsPlayer(skill)) {
      aim.ally = msg.target && this.state.players.has(msg.target) ? msg.target : c.sessionId;
      const a = this.state.players.get(aim.ally)!;
      if (a.dead || dist(p.x, p.y, a.x, a.y) > (skill.range ?? 1) + 0.8) return;
      aim.x = a.x;
      aim.y = a.y;
    }

    p.sp -= sp;
    p.sitting = false;
    seat.cooldowns.set(msg.id, this.now + skillCooldown(skill, seat.derived.delayCut, 1000));
    const castMs = castTime(skill, totalStats(seat.char, seat.derived).dex, seat.derived.castCut);
    if (castMs > 0) {
      // เสียงสูง / ตัวโน้ตทำลาย: stand still for the cast, then it goes off at where the target was
      const sid = c.sessionId;
      const timer = this.clock.setTimeout(() => {
        if (seat.cast?.timer !== timer) return;
        seat.cast = undefined;
        const me = this.state.players.get(sid);
        if (!me || me.dead || this.seats.get(sid) !== seat) return;
        this.broadcast('castEnd', { by: sid, skill: msg.id, done: true });
        this.useSkill(c, seat, me, msg.id, skill, lv, aim);
      }, castMs);
      seat.cast = { id: msg.id, sp, timer };
      this.broadcast('cast', { by: sid, skill: msg.id, ms: castMs, x: aim.x, y: aim.y });
      return;
    }
    this.useSkill(c, seat, p, msg.id, skill, lv, aim);
  }

  private useSkill(c: Client, seat: Seat, p: PlayerState, id: string, skill: SkillDef, lv: number, aim: Aim) {
    const { x: tx, y: ty } = aim;
    let monsterId = aim.monster;
    if (monsterId && this.state.monsters.get(monsterId)?.dead) monsterId = undefined;
    const ally = aim.ally;
    let foeId = aim.foe;
    if (foeId && !this.hostile(c.sessionId, foeId)) foeId = undefined;
    const fx: SkillFx = { by: c.sessionId, skill: id, x: tx, y: ty, target: monsterId ?? foeId ?? ally, hits: [] };
    const base = skill.magic ? seat.derived.matk : seat.derived.atk;
    let power = (skillPower(skill, lv) / 100) * skillStatMult(skill, totalStats(seat.char, seat.derived), seat.derived.hit);
    // จังหวะส่ง from hiding, Slide with Vibrato on
    if (skill.bonusIf && seat.buffs.has(skill.bonusIf.buff)) {
      power *= skill.bonusIf.mult;
      fx.bonus = true;
    }
    // attack skills give a hidden drummer away
    if (skill.power) this.unhide(c.sessionId, seat, p);
    if (skill.scale === 'distance' && (monsterId || foeId)) {
      // dash next to the monster (or player); damage x tiles dashed
      const m = monsterId ? this.state.monsters.get(monsterId)! : this.state.players.get(foeId!)!;
      const d = dist(p.x, p.y, m.x, m.y);
      const stop = Math.min(d, 0.8 + (monsterId ? MONSTERS[(m as MonsterState).key].size * 0.3 : 0.3));
      const nx = m.x - ((m.x - p.x) / Math.max(d, 0.01)) * stop;
      const ny = m.y - ((m.y - p.y) / Math.max(d, 0.01)) * stop;
      power *= Math.max(1, Math.min(skill.range ?? 5, d));
      Object.assign(fx, { fromX: p.x, fromY: p.y });
      if (walkable(this.map, nx, ny)) {
        p.x = nx;
        p.y = ny;
        seat.lastMoveAt = this.now;
        c.send('correct', { x: nx, y: ny });
      }
    } else if (skill.scale === 'crowd') {
      // damage x monsters around you
      let n = 0;
      this.state.monsters.forEach((m) => {
        if (!m.dead && dist(tx, ty, m.x, m.y) <= (skill.radius ?? 1) + MONSTERS[m.key].size * 0.3) n++;
      });
      for (const [sid, f] of this.foes(c.sessionId)) if (sid && dist(tx, ty, f.x, f.y) <= (skill.radius ?? 1) + 0.3) n++;
      power *= Math.max(1, Math.min(CROWD_MAX, n));
    }
    const element: Element = skill.element ?? seat.derived.atkElement ?? 'neutral';
    const rollDamage = (m: MonsterState, brain: Brain) => {
      const def = this.monsterDef(brain, MONSTERS[m.key]);
      const mult = this.elementVs(element, MONSTERS[m.key]);
      if (mult === 0) return 0;
      return Math.max(1, Math.round((base * power * rand(0.95, 1.1) - (skill.magic ? def / 2 : def)) * mult));
    };
    // PVP: the same blow on a player, against their Def and element, at PVP_DAMAGE
    const rollPlayer = (sid: string) => {
      const ts = this.seats.get(sid);
      if (!ts) return 0;
      const mult = elementMult(element, ts.derived.defElement ?? 'neutral', 1);
      if (mult === 0) return 0;
      const def = skill.magic ? ts.derived.mdef / 2 : ts.derived.def;
      return Math.max(1, Math.round((base * power * rand(0.95, 1.1) - def) * mult * PVP_DAMAGE * this.pvpMult(seat, ts)));
    };
    const hitPlayer = (sid: string, dmg: number, at?: number) => {
      fx.hits.push({ p: sid, dmg, ...(at !== undefined ? { at } : {}) });
      const land = () => {
        const ts = this.seats.get(sid);
        const tp = this.state.players.get(sid);
        if (!ts || !tp || tp.dead || !this.seats.has(c.sessionId) || !this.hostile(c.sessionId, sid)) return;
        if (this.blocked(sid, ts)) return;
        this.pvpHurt(c.sessionId, sid, ts, tp, dmg);
      };
      if (at) this.clock.setTimeout(land, at);
      else land();
    };
    const hitMonster = (mid: string, m: MonsterState) => {
      if (!this.mayHit(c.sessionId, m)) return;
      const brain = this.brains.get(mid)!;
      for (let i = 0; i < (skill.hits ?? 1); i++) {
        const dmg = rollDamage(m, brain);
        fx.hits.push({ m: mid, dmg });
        if (dmg > 0) this.damageMonster(mid, m, brain, c.sessionId, dmg);
        else this.engage(brain, c.sessionId);
        if (m.dead) break;
      }
      if (skill.knockback && !m.dead) this.knockBack(m, brain, p.x, p.y, skill.knockback);
    };

    if (skill.bolts && (monsterId || foeId)) {
      // เปิดเพลงให้สาว: one bolt of fire per skill level comes down on the target, waveMs apart
      const sid = c.sessionId;
      const n = Math.max(1, lv);
      const m = monsterId ? this.state.monsters.get(monsterId)! : undefined;
      const brain = monsterId ? this.brains.get(monsterId)! : undefined;
      let left = m?.hp ?? 0;
      for (let i = 0; i < n; i++) {
        const at = WAVE_FALL_MS + i * (skill.waveMs ?? 200);
        if (m && brain && monsterId) {
          if (left <= 0 || !this.mayHit(sid, m)) break;
          const dmg = rollDamage(m, brain);
          left -= dmg;
          fx.hits.push({ m: monsterId, dmg, at });
          this.clock.setTimeout(() => {
            if (m.dead || !this.seats.has(sid)) return;
            if (dmg > 0) this.damageMonster(monsterId!, m, brain, sid, dmg);
            else this.engage(brain, sid);
          }, at);
        } else if (foeId) hitPlayer(foeId, rollPlayer(foeId), at);
      }
      fx.waves = n;
    } else if (skill.type === 'single' && monsterId) {
      hitMonster(monsterId, this.state.monsters.get(monsterId)!);
    } else if (skill.type === 'single' && foeId) {
      for (let i = 0; i < (skill.hits ?? 1); i++) hitPlayer(foeId, rollPlayer(foeId));
    } else if (skill.type === 'line') {
      // a wave that travels from you towards the target: everything in its path gets hit when the wave gets there
      const len = Math.hypot(tx - p.x, ty - p.y) || 1;
      const ux = (tx - p.x) / len;
      const uy = (ty - p.y) / len;
      const ox = p.x;
      const oy = p.y;
      const speed = skill.speed ?? 10;
      Object.assign(fx, { fromX: ox, fromY: oy, dirX: ux, dirY: uy });
      for (const [sid, f] of this.foes(c.sessionId)) {
        const along = (f.x - ox) * ux + (f.y - oy) * uy;
        const side = Math.abs((f.x - ox) * uy - (f.y - oy) * ux);
        if (along < -0.5 || along > (skill.length ?? 5) + 0.3 || side > (skill.width ?? 1) / 2 + 0.3) continue;
        hitPlayer(sid, rollPlayer(sid), Math.round((Math.max(0, along) / speed) * 1000));
      }
      this.state.monsters.forEach((m, mid) => {
        if (m.dead || !this.mayHit(c.sessionId, m)) return;
        const r = MONSTERS[m.key].size * 0.3;
        const along = (m.x - ox) * ux + (m.y - oy) * uy;
        const side = Math.abs((m.x - ox) * uy - (m.y - oy) * ux);
        if (along < -0.5 || along > (skill.length ?? 5) + r || side > (skill.width ?? 1) / 2 + r) return;
        const at = Math.round((Math.max(0, along) / speed) * 1000);
        const brain = this.brains.get(mid)!;
        const dmg = rollDamage(m, brain);
        fx.hits.push({ m: mid, dmg, at });
        this.clock.setTimeout(() => {
          if (!m.dead && this.seats.has(c.sessionId) && dmg > 0) this.damageMonster(mid, m, brain, c.sessionId, dmg);
        }, at);
      });
    } else if (skill.waves || skill.wavesPerLv) {
      // ตัวโน้ตทำลาย: volleys of notes come down on the area; each hits whatever is standing in it right then
      // (the DJ's area spells: one volley per skill level, and some may stun or freeze what they hit)
      const waves = skillWaves(skill, lv);
      fx.waves = waves;
      const tried = new Set<string>(); // a monster rolls for the stun / freeze once per cast
      const r = skill.radius ?? 1;
      const inArea = (m: MonsterState) => {
        const reach = r + MONSTERS[m.key].size * 0.3;
        return skill.square ? Math.abs(m.x - tx) <= reach && Math.abs(m.y - ty) <= reach : dist(tx, ty, m.x, m.y) <= reach;
      };
      const sid = c.sessionId;
      const left = new Map<string, number>(); // HP left after the volleys so far: no numbers on a monster already down
      const foes = [...this.foes(sid)];
      const inAreaP = (f: { x: number; y: number }) => {
        const reach = r + 0.3;
        return skill.square ? Math.abs(f.x - tx) <= reach && Math.abs(f.y - ty) <= reach : dist(tx, ty, f.x, f.y) <= reach;
      };
      for (let w = 0; w < waves; w++) {
        const at = WAVE_FALL_MS + w * (skill.waveMs ?? 300);
        for (const [fid, f] of foes) {
          if (!inAreaP(f)) continue;
          // a player who walks out of the area before the notes land is spared
          const dmg = rollPlayer(fid);
          fx.hits.push({ p: fid, dmg, at });
          this.clock.setTimeout(() => {
            const ts = this.seats.get(fid);
            const tp = this.state.players.get(fid);
            if (!ts || !tp || tp.dead || !this.seats.has(sid) || !inAreaP(tp) || !this.hostile(sid, fid) || this.blocked(fid, ts)) return;
            this.pvpHurt(sid, fid, ts, tp, dmg);
          }, at);
        }
        this.state.monsters.forEach((m, mid) => {
          if (m.dead || !inArea(m) || (left.get(mid) ?? m.hp) <= 0 || !this.mayHit(sid, m)) return;
          const brain = this.brains.get(mid)!;
          // rolled now (the browser shows the numbers as the notes land); a monster that walked out is spared
          const dmg = rollDamage(m, brain);
          left.set(mid, (left.get(mid) ?? m.hp) - dmg);
          fx.hits.push({ m: mid, dmg, at });
          const status = skill.status && !tried.has(mid) && !MONSTERS[m.key].boss && !MONSTERS[m.key].structure
            ? (tried.add(mid), Math.random() * 100 < skill.status.chance) : false;
          this.clock.setTimeout(() => {
            if (m.dead || !this.seats.has(sid) || !inArea(m)) return;
            if (dmg > 0) this.damageMonster(mid, m, brain, sid, dmg);
            else this.engage(brain, sid);
            if (status && !m.dead) this.stun(mid, brain, skill.status!.kind, skill.status!.sec);
          }, at);
        });
      }
    } else if (skill.type === 'wall' && skill.wall) {
      // รถแห่: a wall of fire across the line from you to the target, centred on the target
      const len = Math.hypot(tx - p.x, ty - p.y) || 1;
      const ux = (tx - p.x) / len;
      const uy = (ty - p.y) / len;
      const id = ++this.groundId;
      const ms = skill.wall.secPerLv * Math.max(1, lv) * 1000;
      this.walls.push({
        id, by: c.sessionId, x: tx, y: ty, px: -uy, py: ux, len: skill.wall.length, until: this.now + ms,
        roll: rollDamage, hitAt: new Map(),
      });
      fx.ground = { id, px: -uy, py: ux, len: skill.wall.length, ms };
    } else if (skill.type === 'ward' && skill.ward) {
      // บูทดีเจ: the circle goes down where the friend (or you) stands
      const id = ++this.groundId;
      const ms = skill.ward.secPerLv * Math.max(1, lv) * 1000;
      const blocks = skill.ward.blocksPerLv * Math.max(1, lv);
      this.wards.push({ id, x: tx, y: ty, r: skill.ward.radius, blocks, until: this.now + ms });
      fx.ground = { id, r: skill.ward.radius, ms, blocks };
    } else if (skill.type === 'revive') {
      const a = this.state.players.get(ally ?? '');
      if (a?.dead) {
        a.dead = false;
        a.sitting = false;
        a.hp = Math.max(1, Math.round((a.maxHp * Math.min(100, skillHeal(skill, lv))) / 100));
        fx.hits.push({ p: ally!, dmg: -a.hp });
        this.broadcast('system', { text: `${seat.char.name} ชุบชีวิต ${this.seats.get(ally!)?.char.name ?? ''} สำเร็จ!` });
      }
    } else if (skill.type === 'aoe' || skill.type === 'aoe_self') {
      const until = this.now + debuffSec(skill, lv) * 1000;
      const pulled: string[] = [];
      if (skill.power) {
        for (const [sid, f] of this.foes(c.sessionId)) {
          if (dist(tx, ty, f.x, f.y) > (skill.radius ?? 1) + 0.3) continue;
          for (let i = 0; i < (skill.hits ?? 1); i++) hitPlayer(sid, rollPlayer(sid));
        }
      }
      this.state.monsters.forEach((m, mid) => {
        if (m.dead || dist(tx, ty, m.x, m.y) > (skill.radius ?? 1) + MONSTERS[m.key].size * 0.3) return;
        if (MONSTERS[m.key].structure) {
          if (skill.power) hitMonster(mid, m);
          return; // the crystal can't be pulled, provoked or weakened
        }
        const brain = this.brains.get(mid)!;
        if (skill.provoke || skill.pull) brain.target = c.sessionId;
        if (skill.defDownPct) {
          brain.defDownPct = skill.defDownPct;
          brain.defDownUntil = until;
        }
        if (skill.pull) {
          // Palm muting: everything in range comes running to you (bosses only turn to you)
          brain.pulledUntil = until;
          if (!MONSTERS[m.key].boss) this.pullIn(m, brain, p, pulled.length);
          pulled.push(mid);
        }
        if (skill.power) hitMonster(mid, m);
      });
      if (skill.pull) fx.pulled = pulled;
    } else if (skill.type === 'heal' || skill.type === 'heal_target') {
      const amount = skillHeal(skill, lv) + seat.char.int * 2;
      this.state.players.forEach((a, sid) => {
        if (a.dead) return;
        const inRange = skill.type === 'heal' ? dist(p.x, p.y, a.x, a.y) <= (skill.radius ?? 1) : sid === ally;
        if (!inRange) return;
        a.hp = Math.min(a.maxHp, a.hp + amount);
        fx.hits.push({ p: sid, dmg: -amount });
      });
    } else if (skill.buff && (skill.type === 'buff' || skill.type === 'buff_target' || skill.type === 'buff_party')) {
      // buff: yourself; buff_target: the player you picked; buff_party: you and your party members on this map
      let to: string[] = [skill.type === 'buff_target' ? ally! : c.sessionId];
      if (skill.type === 'buff_party') {
        const party = Parties.of(seat.char.id);
        if (party) {
          const ids = new Set(party.members.map((m) => m.id));
          to = [...this.seats].filter(([sid, s]) => ids.has(s.char.id) && !this.state.players.get(sid)?.dead).map(([sid]) => sid);
          if (!to.includes(c.sessionId)) to.push(c.sessionId);
        }
        fx.allies = to;
      }
      for (const sid of to) {
        const ts = this.seats.get(sid);
        const tp = this.state.players.get(sid);
        if (!ts || !tp) continue;
        const b = this.buffFor(skill, lv);
        ts.buffs.set(id, b);
        this.applyDerived(ts, tp);
        ts.client.send('buff', { skill: id, seconds: skill.buff.durationSec, blocks: b.blocks || undefined });
      }
    }
    this.broadcast('skill', fx);
  }

  /** Damage multiplier for `el` against this monster's element and level. */
  private elementVs(el: Element | undefined, def: MonsterDef) {
    const [mel, lv] = monsterElement(def);
    return elementMult(el ?? 'neutral', mel, lv);
  }

  /** Tag on a hit message so browsers can show "weak" / "resist": 'up' >= 150%, 'down' < 75%, '' otherwise. */
  private elTag(mult: number) {
    return mult >= 1.5 ? 'up' : mult < 0.75 ? 'down' : '';
  }

  /** The element converter on a player's weapon, for carrying it to the next map. */
  private endowOf(seat: Seat) {
    for (const [k, b] of seat.buffs) {
      if (b.endow && b.until > this.now) return { item: k.slice(5), until: Date.now() + (b.until - this.now) };
    }
    return undefined;
  }

  /** Monster Def, lowered while Palm muting's debuff lasts. */
  private monsterDef(b: Brain, def: MonsterDef) {
    return b.defDownUntil && b.defDownUntil > this.now ? def.def * (1 - (b.defDownPct ?? 0) / 100) : def.def;
  }

  /** Pushes a monster `tiles` straight away from (fx, fy), stopping at walls. Bosses don't budge. */
  /** Stuns (or freezes) a monster for `sec`: it stands still and doesn't attack; every browser draws it. */
  private stun(id: string, b: Brain, kind: 'stun' | 'freeze', sec: number) {
    b.stunUntil = Math.max(b.stunUntil ?? 0, this.now + sec * 1000);
    this.broadcast('mstatus', { m: id, kind, ms: sec * 1000 });
  }

  /** รถแห่: every monster standing in a wall of fire burns and is thrown back 1 tile (at most every 0.4 s per wall). */
  private burnWalls() {
    this.walls = this.walls.filter((w) => w.until > this.now);
    for (const w of this.walls) {
      // across the wall = the direction the caster threw it
      const ux = w.py;
      const uy = -w.px;
      this.state.monsters.forEach((m, mid) => {
        if (m.dead || !this.mayHit(w.by, m)) return;
        const r = MONSTERS[m.key].size * 0.3;
        const along = (m.x - w.x) * w.px + (m.y - w.y) * w.py;
        const across = (m.x - w.x) * ux + (m.y - w.y) * uy;
        if (Math.abs(along) > w.len / 2 + r || Math.abs(across) > 0.5 + r) return;
        if ((w.hitAt.get(mid) ?? -Infinity) + 400 > this.now) return;
        w.hitAt.set(mid, this.now);
        const brain = this.brains.get(mid)!;
        const dmg = this.seats.has(w.by) ? w.roll(m, brain) : 0;
        this.broadcast('burn', { by: w.by, m: mid, dmg, wall: w.id });
        if (dmg > 0) this.damageMonster(mid, m, brain, w.by, dmg);
        // thrown back the way it came (away from the wall's line), unless it is a boss or the crystal
        if (!m.dead && !MONSTERS[m.key].boss && !MONSTERS[m.key].structure) {
          const side = across >= 0 ? 1 : -1;
          this.knockBack(m, brain, m.x - ux * side, m.y - uy * side, 1);
        }
      });
    }
  }

  /** บูทดีเจ: the circle a player at (x, y) is standing in that still has blocks left, if any. */
  private wardAt(x: number, y: number) {
    return this.wards.find((w) => w.blocks > 0 && w.until > this.now && dist(w.x, w.y, x, y) <= w.r + 0.15);
  }

  /** A melee physical hit on a player stopped by a บูทดีเจ circle (true = blocked). */
  private wardBlocks(sid: string, p: PlayerState) {
    const w = this.wardAt(p.x, p.y);
    if (!w) return false;
    w.blocks--;
    this.broadcast('ward', { id: w.id, to: sid, blocks: w.blocks });
    return true;
  }

  private knockBack(m: MonsterState, b: Brain, fx: number, fy: number, tiles: number) {
    if (MONSTERS[m.key].boss || MONSTERS[m.key].structure) return;
    const d = dist(fx, fy, m.x, m.y) || 1;
    const ux = (m.x - fx) / d;
    const uy = (m.y - fy) / d;
    for (let i = 0; i < tiles * 4; i++) {
      const nx = m.x + ux * 0.25;
      const ny = m.y + uy * 0.25;
      if (!this.monsterCanStand(nx, ny)) break;
      m.x = nx;
      m.y = ny;
    }
    b.wanderTo = null;
  }

  /** Palm muting: puts a monster in a ring right next to the player (the n-th one pulled). */
  private pullIn(m: MonsterState, b: Brain, p: PlayerState, n: number) {
    const r = 1.0 + MONSTERS[m.key].size * 0.35;
    const a0 = Math.atan2(m.y - p.y, m.x - p.x);
    for (let k = 0; k < 6; k++) {
      const a = a0 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.6 + n * 0.05;
      const nx = p.x + Math.cos(a) * r;
      const ny = p.y + Math.sin(a) * r;
      if (this.monsterCanStand(nx, ny) || walkable(this.map, nx, ny)) {
        m.x = nx;
        m.y = ny;
        break;
      }
    }
    b.wanderTo = null;
  }

  /** Ends หนีไปกลับ PR. */
  private unhide(sid: string, seat: Seat, p: PlayerState) {
    for (const [k, b] of seat.buffs) {
      if (!b.stealth) continue;
      seat.buffs.delete(k);
      seat.client.send('buff', { skill: k, seconds: 0 });
    }
    if (p.hidden) {
      p.hidden = false;
      this.broadcast('fx', { kind: 'reveal', to: sid });
    }
  }

  private engage(b: Brain, sid: string) {
    if (!b.target) b.target = sid;
  }

  private damageMonster(id: string, m: MonsterState, brain: Brain, sid: string, amount: number) {
    if (m.dead) return;
    this.lifesteal(sid, Math.min(amount, m.hp));
    m.hp = Math.max(0, m.hp - amount);
    brain.damage.set(sid, (brain.damage.get(sid) ?? 0) + amount);
    if (isBot(brain.target) && this.seats.has(sid)) brain.target = sid; // a real player takes it over from a bot
    this.engage(brain, sid);
    if (m.hp <= 0) this.killMonster(id, m, brain);
  }

  // ------------------------------------------------------------ PVP and the guild war

  /** `a` may hurt `b`: a PVP map (the castle only during the war), both standing, not in one party or guild. */
  private hostile(a: string, b: string) {
    if (!this.pvp || a === b) return false;
    const sa = this.seats.get(a);
    const sb = this.seats.get(b);
    const pa = this.state.players.get(a);
    const pb = this.state.players.get(b);
    if (!sa || !sb || !pa || !pb || pa.dead || pb.dead) return false;
    const party = Parties.of(sa.char.id);
    if (party && party === Parties.of(sb.char.id)) return false;
    return !Guilds.allies(sa.char.id, sb.char.id);
  }

  /** Every player `sid` may hurt right now. */
  private *foes(sid: string): Generator<[string, PlayerState]> {
    if (!this.pvp) return;
    for (const [id, p] of this.state.players) if (this.hostile(sid, id)) yield [id, p];
  }

  /** Monsters can always be hit; the crystal only during the war, by a guild that doesn't hold the castle. */
  private mayHit(sid: string, m: MonsterState) {
    if (!MONSTERS[m.key]?.structure) return true;
    const seat = this.seats.get(sid);
    const g = seat && Guilds.of(seat.char.id);
    return this.map.id === CASTLE_MAP && !!warNow() && !!g && Guilds.castleOwner() !== g;
  }

  private crystalRefusal(c: Client, seat: Seat) {
    const g = Guilds.of(seat.char.id);
    const text = !warNow() ? 'ตีคริสตัลได้เฉพาะช่วงสงครามกิลด์' : !g ? 'ต้องอยู่ในกิลด์ถึงจะตีคริสตัลได้' : 'กิลด์ของคุณครองปราสาทอยู่ ต้องปกป้องคริสตัล';
    c.send('error', { text });
  }

  /** The crystal broke: the guild that did the most damage to it takes the castle. */
  private crystalBroken(m: MonsterState, b: Brain) {
    const byGuild = new Map<string, number>();
    for (const [sid, d] of b.damage) {
      const seat = this.seats.get(sid);
      const g = seat && Guilds.of(seat.char.id);
      if (g && g !== Guilds.castleOwner()) byGuild.set(g.id, (byGuild.get(g.id) ?? 0) + d);
    }
    b.damage.clear();
    b.target = null;
    const winner = [...byGuild].sort((x, y) => y[1] - x[1])[0]?.[0];
    if (winner) Guilds.capture(winner);
    this.broadcast('fx', { kind: 'crystal', to: '' });
    this.clock.setTimeout(() => {
      Object.assign(m, { hp: m.maxHp, dead: false });
      this.broadcast('pvp', this.pvpInfo());
    }, (b.spawn.respawnSec ?? 3) * 1000);
    this.broadcast('pvp', this.pvpInfo());
  }

  /** The castle: the war starting or ending turns PVP on or off (and a fresh crystal at the start). */
  private warTick() {
    const on = pvpOn(this.map.id);
    if (on === this.pvp) return;
    this.pvp = on;
    const m = this.state.monsters.get('emp');
    if (m && on) Object.assign(m, { hp: m.maxHp, dead: false });
    this.brains.get('emp')?.damage.clear();
    this.broadcast('pvp', this.pvpInfo());
    this.broadcast('system', { text: on ? '⚔ สงครามกิลด์เริ่มแล้ว! ตีคริสตัลแห่งเสียงในลานบัลลังก์ให้แตกเพื่อยึดปราสาท' : '⚔ สงครามกิลด์จบแล้ว' });
  }

  private pvpInfo(): PvpInfo {
    if (this.map.id !== CASTLE_MAP) return { on: this.pvp };
    const i = Guilds.castleInfo();
    return { on: this.pvp, owner: i.owner, warEnds: i.warEnds, nextWar: i.nextWar };
  }

  /** Where someone gets up (or arrives) on a PVP map. */
  private pvpSpawn(seat: Seat) {
    if (this.map.id === ARENA_MAP) {
      const [x, y] = ARENA_SPAWNS[Math.floor(Math.random() * ARENA_SPAWNS.length)];
      return { x, y };
    }
    const g = Guilds.of(seat.char.id);
    return g && g === Guilds.castleOwner() ? { ...CASTLE_INNER } : { ...this.map.spawn };
  }

  /** PVP bonuses from equipment and cards: attacker's "ตีผู้เล่น +%" against the target's "ลดดาเมจจากผู้เล่น %". */
  private pvpMult(from: Seat, to: Seat) {
    return (1 + (from.derived.pvpAtk ?? 0) / 100) * (1 - (to.derived.pvpDef ?? 0) / 100);
  }

  /** A shield buff (ประสานเสียง) eats the hit: true if it did. */
  private blocked(sid: string, seat: Seat) {
    for (const [k, b] of seat.buffs) {
      if (!b.blocks) continue;
      b.blocks--;
      if (b.blocks <= 0) {
        seat.buffs.delete(k);
        seat.client.send('buff', { skill: k, seconds: 0 });
      } else seat.client.send('buff', { skill: k, seconds: (b.until - this.now) / 1000, blocks: b.blocks });
      this.broadcast('phit', { to: sid, dmg: 0, block: true });
      return true;
    }
    return false;
  }

  /** A normal attack on another player. */
  private pvpAttack(c: Client, seat: Seat, p: PlayerState, to: string) {
    const ts = this.seats.get(to);
    const tp = this.state.players.get(to);
    if (!ts || !tp || p.dead || tp.dead || seat.cast) return;
    if (!this.hostile(c.sessionId, to)) return c.send('error', { text: this.pvp ? 'ตีคนในปาร์ตี้/กิลด์เดียวกันไม่ได้' : 'ที่นี่ตีผู้เล่นไม่ได้' });
    if (this.now - seat.lastAttack < seat.derived.attackDelay * 0.9) return;
    const cls = CLASSES[seat.char.cls];
    if (dist(p.x, p.y, tp.x, tp.y) > cls.range + 0.3 + 0.8) return;
    seat.lastAttack = this.now;
    p.sitting = false;
    this.unhide(c.sessionId, seat, p);
    if (Math.random() > hitChance(seat.derived.hit, ts.derived.flee)) {
      this.broadcast('phit', { by: c.sessionId, to, dmg: 0, crit: false });
      return;
    }
    let dmg: number;
    if (cls.attackType === 'magic' && p.sp >= MAGIC_SP_COST) {
      p.sp -= MAGIC_SP_COST;
      dmg = seat.derived.matk * rand(0.95, 1.15) - ts.derived.mdef / 2;
    } else dmg = seat.derived.atk * rand(0.9, 1.1) - ts.derived.def;
    const crit = Math.random() < seat.derived.crit / 100;
    if (crit) dmg = dmg * 1.4 + ts.derived.def;
    const mult = elementMult(seat.derived.atkElement ?? 'neutral', ts.derived.defElement ?? 'neutral', 1);
    const amount = mult === 0 ? 0 : Math.max(1, Math.round(dmg * mult * PVP_DAMAGE * this.pvpMult(seat, ts)));
    if (amount > 0 && cls.attackType === 'melee' && this.wardBlocks(to, tp)) {
      this.broadcast('phit', { by: c.sessionId, to, dmg: 0, block: true, swing: true });
      return;
    }
    if (amount > 0 && this.blocked(to, ts)) {
      this.broadcast('phit', { by: c.sessionId, to, dmg: 0, block: true, swing: true });
      return;
    }
    this.broadcast('phit', { by: c.sessionId, to, dmg: amount, crit });
    if (amount > 0) this.pvpHurt(c.sessionId, to, ts, tp, amount);
  }

  /** ดูดเลือด (การ์ดราชาเสือโคร่ง): the attacker gets back their lifesteal % of the damage dealt as HP. */
  private lifesteal(sid: string, dealt: number) {
    const pct = this.seats.get(sid)?.derived.lifesteal ?? 0;
    const p = pct > 0 && dealt > 0 ? this.state.players.get(sid) : undefined;
    if (!p || p.dead || p.hp >= p.maxHp) return;
    p.hp = Math.min(p.maxHp, p.hp + Math.max(1, Math.floor((dealt * pct) / 100)));
  }

  /** Damage from another player; a kill counts on the arena scoreboard. */
  private pvpHurt(by: string, sid: string, seat: Seat, p: PlayerState, dmg: number) {
    if (p.dead) return;
    this.lifesteal(by, Math.min(dmg, p.hp));
    seat.pvpHitAt = this.now;
    seat.pvpHitBy = by;
    this.unhide(sid, seat, p);
    this.hurt(sid, seat, p, dmg);
    if (!p.dead) return;
    const killer = this.seats.get(by);
    this.broadcast('system', { text: `⚔ ${killer?.char.name ?? '?'} ล้ม ${seat.char.name}` });
    if (this.map.id !== ARENA_MAP) return;
    const score = (s: Seat) => {
      const row = this.scores.get(s.char.id) ?? { name: s.char.name, guild: '', kills: 0, deaths: 0 };
      row.name = s.char.name;
      row.guild = Guilds.nameOf(s.char.id);
      this.scores.set(s.char.id, row);
      return row;
    };
    if (killer) score(killer).kills++;
    score(seat).deaths++;
    const top = this.topScores();
    const json = JSON.stringify(top);
    if (json !== this.scoresSent) {
      this.scoresSent = json;
      this.broadcast('pvpScore', top);
    }
  }

  private topScores(): PvpScore[] {
    return [...this.scores.values()].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths).slice(0, 10);
  }

  /** ผู้คุมลานประลอง / ทหารประกาศสงครามกิลด์: free trip to the arena or the castle. */
  private onNpcGo(c: Client, msg: { to: string }) {
    const p = this.state.players.get(c.sessionId);
    const seat = this.seats.get(c.sessionId);
    const dest = msg?.to === ARENA_MAP ? ARENA_MAP : msg?.to === CASTLE_MAP ? CASTLE_MAP : '';
    if (!p || !seat || p.dead || !dest || dest === this.map.id) return;
    const npcId = dest === ARENA_MAP ? 'pvp' : 'gvg';
    const npc = this.map.npcs.find((n) => n.id === npcId && dist(p.x, p.y, n.x + 0.5, n.y + 0.5) < 3.5);
    if (!npc) return c.send('error', { text: 'เดินเข้าไปใกล้ NPC ก่อน' });
    this.cancelTrade(seat.trade, 'อีกฝ่ายออกจากแผนที่');
    const to = getMap(dest);
    const g = Guilds.of(seat.char.id);
    const at = dest === CASTLE_MAP && g && g === Guilds.castleOwner() ? CASTLE_INNER : to.spawn;
    arrivals.set(seat.char.id, { map: dest, x: at.x, y: at.y, at: Date.now(), hp: p.hp, sp: p.sp, endow: this.endowOf(seat), ride: seat.riding });
    c.send('warp', { map: dest });
    MapRoom.db
      .saveState(seat.userId, seat.char.id, { hp: p.hp, sp: p.sp, map: dest, x: at.x, y: at.y })
      .catch((e) => console.warn('npc go save failed', e.message));
  }

  /** Runs a guild action (some wait for the database); a refusal goes back as an error toast. */
  private guild(c: Client, fn: (charId: string) => void | Promise<void>) {
    const seat = this.seats.get(c.sessionId);
    if (!seat) return;
    const err = (e: unknown) => c.send('error', { text: (e as Error).message });
    try {
      const r = fn(seat.char.id);
      if (r) r.catch(err);
    } catch (e) {
      err(e);
    }
  }

  private async createGuild(c: Client, me: string, name: unknown) {
    const p = this.state.players.get(c.sessionId);
    const guildNpc = this.map.npcs.find((n) => n.id === 'guild');
    if (!p || !guildNpc || dist(p.x, p.y, guildNpc.x + 0.5, guildNpc.y + 0.5) > 3.5) throw new Error('สร้างกิลด์ได้ที่นายทะเบียนกิลด์ในเมืองเมโลเดีย');
    await Guilds.create(me, name);
  }

  // ------------------------------------------------------------ trading

  private onTradeRequest(c: Client, msg: { to: string }) {
    if (isBot(msg?.to)) return c.send('error', { text: `${this.bots?.name(msg.to!) || 'ผู้เล่นคนนี้'} กำลังยุ่งอยู่ ไม่รับแลกเปลี่ยนตอนนี้` });
    const me = this.seats.get(c.sessionId);
    const other = this.seats.get(msg?.to);
    const pa = this.state.players.get(c.sessionId);
    const pb = this.state.players.get(msg?.to);
    if (!me || !other || !pa || !pb || me === other) return;
    // asking again (same or another player) replaces our own unanswered request
    if (me.trade && !me.trade.open && me.trade.a === c.sessionId) this.cancelTrade(me.trade, 'ยกเลิกคำขอแลกเปลี่ยนเดิมแล้ว');
    if (me.trade) return c.send('error', { text: 'คุณกำลังแลกเปลี่ยนอยู่ ปิดหน้าต่างแลกเปลี่ยนก่อน' });
    if (other.trade) return c.send('error', { text: `${other.char.name} กำลังแลกเปลี่ยนกับคนอื่นอยู่ ลองใหม่อีกครั้ง` });
    if (other.char.id === me.char.id) return c.send('error', { text: 'แลกกับตัวเองไม่ได้' });
    if (dist(pa.x, pa.y, pb.x, pb.y) > 6) return c.send('error', { text: 'อยู่ไกลเกินไป เดินเข้าไปใกล้ ๆ ก่อน' });
    const trade: Trade = {
      a: c.sessionId, b: msg.to, open: false,
      offers: { [c.sessionId]: { items: [], zeny: 0 }, [msg.to]: { items: [], zeny: 0 } },
      locked: {}, confirmed: {},
    };
    me.trade = trade;
    other.trade = trade;
    trade.expire = this.clock.setTimeout(() => {
      if (!trade.open) this.cancelTrade(trade, `${other.char.name} ไม่ได้ตอบคำขอแลกเปลี่ยน`);
    }, 30_000);
    other.client.send('tradeInvite', { from: c.sessionId, name: me.char.name, level: me.char.level });
    c.send('system', { text: `ส่งคำขอแลกเปลี่ยนไปที่ ${other.char.name} แล้ว` });
  }

  private onTradeRespond(c: Client, msg: { accept: boolean }) {
    const seat = this.seats.get(c.sessionId);
    const trade = seat?.trade;
    if (!trade || trade.b !== c.sessionId || trade.open) return;
    if (!msg?.accept) return this.cancelTrade(trade, `${seat.char.name} ปฏิเสธการแลกเปลี่ยน`);
    trade.open = true;
    trade.expire?.clear();
    this.sendTrade(trade);
  }

  private onTradeOffer(c: Client, msg: TradeOffer) {
    const seat = this.seats.get(c.sessionId);
    const trade = seat?.trade;
    if (!seat || !trade?.open || trade.locked[c.sessionId]) return;
    // only keep what the player really has
    const items: TradeOffer['items'] = [];
    for (const o of Array.isArray(msg?.items) ? msg.items.slice(0, 10) : []) {
      const row = seat.inv.find((i) => i.id === o?.inv);
      const qty = Math.floor(Number(o?.qty));
      if (row && !row.equipped && qty >= 1 && qty <= row.qty && !items.some((x) => x.inv === row.id)) items.push({ inv: row.id, qty });
    }
    const zeny = Math.max(0, Math.min(seat.char.zeny, Math.floor(Number(msg?.zeny) || 0)));
    trade.offers[c.sessionId] = { items, zeny };
    trade.locked = {};
    trade.confirmed = {};
    this.sendTrade(trade);
  }

  private onTradeLock(c: Client) {
    const trade = this.seats.get(c.sessionId)?.trade;
    if (!trade?.open) return;
    trade.locked[c.sessionId] = true;
    this.sendTrade(trade);
  }

  private async onTradeConfirm(c: Client) {
    const trade = this.seats.get(c.sessionId)?.trade;
    if (!trade?.open || !trade.locked[trade.a] || !trade.locked[trade.b]) return;
    trade.confirmed[c.sessionId] = true;
    this.sendTrade(trade);
    if (!trade.confirmed[trade.a] || !trade.confirmed[trade.b]) return;

    const sa = this.seats.get(trade.a)!;
    const sb = this.seats.get(trade.b)!;
    sa.trade = undefined;
    sb.trade = undefined;
    try {
      await MapRoom.db.trade(
        { userId: sa.userId, charId: sa.char.id, offer: trade.offers[trade.a] },
        { userId: sb.userId, charId: sb.char.id, offer: trade.offers[trade.b] },
      );
      for (const s of [sa, sb]) {
        s.client.send('tradeDone', { ok: true });
        await this.resync(s);
      }
    } catch (e) {
      for (const s of [sa, sb]) s.client.send('tradeDone', { ok: false, text: (e as Error).message });
    }
  }

  // ------------------------------------------------------------ player shops (เปิดแผงขายของ)

  private onShopOpen(c: Client, msg: { title?: string; items?: { inv: string; qty: number; price: number }[] }) {
    const seat = this.seats.get(c.sessionId);
    const p = this.state.players.get(c.sessionId);
    if (!seat || !p || p.dead) return;
    const fail = (text: string) => c.send('error', { text });
    const lv = seat.char.skills?.[VEND_SKILL] ?? 0;
    if (lv < 1) return fail('ต้องเรียนสกิลเปิดแผงขายของก่อน');
    if (!this.map.safe || this.pvp) return fail('เปิดร้านได้เฉพาะในเมือง');
    if (seat.trade) return fail('กำลังแลกเปลี่ยนอยู่');
    if (seat.shop) return fail('เปิดร้านอยู่แล้ว');
    if (seat.cast) return fail('กำลังร่ายสกิลอยู่');
    for (const [sid, o] of this.state.players) {
      if (sid !== c.sessionId && o.shop && dist(o.x, o.y, p.x, p.y) < 1.2) return fail('ใกล้ร้านอื่นเกินไป ขยับออกไปอีกนิด');
    }
    const list = Array.isArray(msg?.items) ? msg.items : [];
    if (!list.length) return fail('ยังไม่ได้เลือกของที่จะขาย');
    const max = vendSlots(lv);
    if (list.length > max) return fail(`สกิล Lv ${lv} วางของได้สูงสุด ${max} ชนิด`);
    const items: ShopItem[] = [];
    for (const o of list) {
      const row = seat.inv.find((r) => r.id === o?.inv);
      const qty = Math.floor(Number(o?.qty));
      const price = Math.floor(Number(o?.price));
      if (!row || row.equipped || items.some((i) => i.inv === row.id) || !(qty >= 1 && qty <= row.qty)) return fail('ของในร้านไม่ถูกต้อง (ถอดของที่ใส่อยู่ก่อน)');
      if (!(price >= 1 && price <= VEND_MAX_PRICE)) return fail(`ตั้งราคาได้ 1 - ${VEND_MAX_PRICE.toLocaleString()} z`);
      items.push({ inv: row.id, item: row.item_id, qty, price, refine: row.refine ?? 0, cards: row.cards ?? [] });
    }
    const title = cleanText(msg?.title, 30) || `ร้านของ ${seat.char.name}`;
    seat.shop = { title, items };
    p.shop = title;
    if (seat.riding) {
      seat.riding = false;
      this.applyDerived(seat, p);
    }
    p.sitting = true;
    c.send('shopMine', this.shopOf(c.sessionId, seat));
  }

  /** The shop as the browsers see it (null = closed). */
  private shopOf(sid: string, seat: Seat) {
    const shop = seat.shop;
    if (!shop) return { sid, open: false };
    return { sid, open: true, name: seat.char.name, title: shop.title, items: shop.items };
  }

  private closeShop(sid: string, text?: string) {
    const seat = this.seats.get(sid);
    if (!seat?.shop) return;
    seat.shop = undefined;
    const p = this.state.players.get(sid);
    if (p) {
      p.shop = '';
      p.sitting = false;
    }
    seat.client.send('shopMine', { sid, open: false, text });
  }

  /** After the seller's bag changed: drop what they no longer have, sell no more than they hold. */
  private fitShop(sid: string, seat: Seat) {
    const shop = seat.shop;
    if (!shop) return;
    shop.items = shop.items.filter((it) => {
      const row = seat.inv.find((r) => r.id === it.inv);
      if (!row || row.equipped || row.item_id !== it.item) return false;
      it.qty = Math.min(it.qty, row.qty);
      return it.qty > 0;
    });
    if (!shop.items.length) this.closeShop(sid, 'ของในร้านหมดแล้ว ปิดร้านอัตโนมัติ');
    else seat.client.send('shopMine', this.shopOf(sid, seat));
  }

  private onShopView(c: Client, msg: { to: string }) {
    if (isBot(msg?.to)) return c.send('shopList', this.bots?.shopOf(msg.to) ?? { sid: msg.to, open: false });
    const seller = this.seats.get(msg?.to);
    if (!seller?.shop) return c.send('shopList', { sid: msg?.to, open: false });
    c.send('shopList', this.shopOf(msg.to, seller));
  }

  private async onShopBuy(c: Client, msg: { to: string; inv: string; qty: number }) {
    if (isBot(msg?.to)) return this.onBotShopBuy(c, msg);
    const buyer = this.seats.get(c.sessionId);
    const seller = this.seats.get(msg?.to);
    const shop = seller?.shop;
    const fail = (text: string) => {
      c.send('error', { text });
      if (seller) c.send('shopList', this.shopOf(msg.to, seller));
    };
    if (!buyer || !seller || !shop || msg.to === c.sessionId) return fail('ร้านนี้ปิดไปแล้ว');
    const it = shop.items.find((i) => i.inv === msg?.inv);
    const qty = Math.floor(Number(msg?.qty));
    if (!it || !(qty >= 1 && qty <= it.qty)) return fail('ของหมดแล้ว หรือจำนวนไม่ถูกต้อง');
    if (buyer.trade || seller.trade) return fail('กำลังแลกเปลี่ยนอยู่ ลองใหม่อีกครั้ง');
    if (seller.shopBusy) return fail('ร้านกำลังขายให้คนอื่นอยู่ ลองใหม่อีกครั้ง');
    const total = it.price * qty;
    if (total > VEND_MAX_TOTAL) return fail(`ซื้อครั้งละไม่เกิน ${VEND_MAX_TOTAL.toLocaleString()} z`);
    if (buyer.char.zeny < total) return fail('เงินไม่พอ');
    seller.shopBusy = true;
    try {
      // the same atomic swap as a trade: the seller hands over the items, the buyer the zeny
      await MapRoom.db.trade(
        { userId: seller.userId, charId: seller.char.id, offer: { items: [{ inv: it.inv, qty }], zeny: 0 } },
        { userId: buyer.userId, charId: buyer.char.id, offer: { items: [], zeny: total } },
      );
      it.qty -= qty;
      const name = ITEMS[it.item]?.name ?? it.item;
      seller.client.send('shopSold', { item: it.item, name, qty, zeny: total, buyer: buyer.char.name });
      c.send('shopBought', { item: it.item, name, qty, zeny: total, seller: seller.char.name });
      // equipment moves as a whole row, a stack shrinks: reload both bags (fitShop trims the shop)
      await this.resync(buyer);
      if (this.seats.get(msg.to) === seller) await this.resync(seller);
      c.send('shopList', this.shopOf(msg.to, seller));
    } catch (e) {
      fail(`ซื้อไม่สำเร็จ: ${(e as Error).message}`);
    } finally {
      seller.shopBusy = false;
    }
  }

  /** Buying from a bot's shop: ป้ามะลิ's price minus 10%, paid to nobody (the database just takes the zeny). */
  private async onBotShopBuy(c: Client, msg: { to: string; inv: string; qty: number }) {
    const buyer = this.seats.get(c.sessionId);
    const bots = this.bots;
    const fail = (text: string) => {
      c.send('error', { text });
      if (bots) c.send('shopList', bots.shopOf(msg.to));
    };
    const qty = Math.floor(Number(msg?.qty));
    const it = bots?.shopItem(msg.to, msg?.inv, qty);
    if (!buyer || !bots || !it) return fail('ของหมดแล้ว หรือจำนวนไม่ถูกต้อง');
    if (buyer.busy) return fail('กำลังทำรายการอื่นอยู่ ลองใหม่อีกครั้ง');
    const total = it.price * qty;
    if (buyer.char.zeny < total) return fail('เงินไม่พอ');
    buyer.busy = true;
    try {
      buyer.char = await MapRoom.db.botShopBuy(buyer.userId, buyer.char.id, it.item, qty);
      bots.sold(msg.to, it.inv, qty);
      const name = ITEMS[it.item]?.name ?? it.item;
      c.send('shopBought', { item: it.item, name, qty, zeny: total, seller: bots.name(msg.to) });
      await this.resync(buyer);
      c.send('shopList', bots.shopOf(msg.to));
    } catch (e) {
      const m = (e as Error).message;
      fail(/bot_shop_buy/.test(m) ? 'ร้านนี้ยังเปิดไม่ได้ (ต้องรัน add-bot-shops.sql ใน Supabase ก่อน)' : `ซื้อไม่สำเร็จ: ${m}`);
    } finally {
      buyer.busy = false;
    }
  }

  private sendTrade(trade: Trade) {
    for (const [me, other] of [[trade.a, trade.b], [trade.b, trade.a]]) {
      const seat = this.seats.get(me);
      const otherSeat = this.seats.get(other);
      if (!seat || !otherSeat) continue;
      // show the other side's items by item id (their inventory ids mean nothing to us)
      const theirs = trade.offers[other].items.map((o) => {
        const row = otherSeat.inv.find((i) => i.id === o.inv);
        return { item: row?.item_id ?? '', qty: o.qty, refine: row?.refine ?? 0, cards: row?.cards ?? [] };
      });
      seat.client.send('tradeState', {
        with: otherSeat.char.name,
        mine: trade.offers[me],
        theirs: { items: theirs, zeny: trade.offers[other].zeny },
        lockedMine: !!trade.locked[me], lockedTheirs: !!trade.locked[other],
        confirmedMine: !!trade.confirmed[me], confirmedTheirs: !!trade.confirmed[other],
      });
    }
  }

  private cancelTrade(trade: Trade | undefined, text: string) {
    if (!trade) return;
    trade.expire?.clear();
    for (const sid of [trade.a, trade.b]) {
      const s = this.seats.get(sid);
      if (s?.trade === trade) {
        s.trade = undefined;
        s.client.send('tradeClosed', { text });
      }
    }
  }

  // ------------------------------------------------------------ simulation

  private tick(dtMs: number) {
    this.now += dtMs;
    const dt = Math.min(dtMs, 100) / 1000;
    this.state.monsters.forEach((m, id) => this.updateMonster(id, m, this.brains.get(id)!, dt));
    if (this.walls.length) this.burnWalls();
    if (this.wards.length) this.wards = this.wards.filter((w) => w.until > this.now && w.blocks > 0);
    this.bots?.tick(dtMs);
    for (const [sid, seat] of this.seats) {
      let changed = false;
      for (const [k, b] of seat.buffs) {
        if (b.until <= this.now) {
          seat.buffs.delete(k);
          changed = true;
        }
      }
      const p = this.state.players.get(sid);
      if (changed && p) this.applyDerived(seat, p);
    }
  }

  private updateMonster(id: string, m: MonsterState, b: Brain, dt: number) {
    if (m.dead) return;
    const def = MONSTERS[m.key];
    if (def.structure) return; // the crystal just stands there
    if (b.stunUntil) {
      // stunned / frozen (the DJ's spells): stands still, doesn't hit back
      if (this.now < b.stunUntil) return;
      b.stunUntil = undefined;
    }
    const home = { x: (b.spawn.area[0] + b.spawn.area[2]) / 2, y: (b.spawn.area[1] + b.spawn.area[3]) / 2 };

    let target = b.target ? this.state.players.get(b.target) : undefined;
    const leash = !(b.pulledUntil && b.pulledUntil > this.now) && dist(m.x, m.y, home.x, home.y) > 18;
    // a hidden player (หนีไปกลับ PR) can only be seen by bosses
    if (target && (target.dead || leash || (target.hidden && !def.boss))) {
      b.target = null;
      target = undefined;
    }
    if (!target && def.aggressive) {
      let best = 5;
      this.state.players.forEach((p, sid) => {
        const d = dist(m.x, m.y, p.x, p.y);
        if (!p.dead && (!p.hidden || def.boss) && d < best) {
          best = d;
          b.target = sid;
          target = p;
        }
      });
    }

    let goal: { x: number; y: number } | null = null;
    let speed = def.speed / TILE_PX;
    // a monster with skills stands still while it casts, and starts a new one every few seconds in a fight
    if (b.casting) {
      if (this.now >= b.casting.until) this.monsterSkillLands(id, m, b);
      return;
    }
    if (target && def.skills?.length && this.now >= (b.skillAt ?? 0) && this.monsterSkillStart(id, m, b, def, target)) return;
    if (target) {
      // an archer or a caster shoots from a distance; the rest walk up and strike
      const reach = def.ranged ? RANGED_REACH : 1.0 + def.size * 0.35;
      if (dist(m.x, m.y, target.x, target.y) > reach) goal = { x: target.x, y: target.y };
      else if (this.now - b.lastAttack > 1600) {
        b.lastAttack = this.now;
        this.monsterHit(id, m, b.target!, target);
      }
      speed *= 1.3;
    } else {
      if (this.now > b.wanderAt) {
        b.wanderAt = this.now + rand(2500, 6000);
        b.wanderTo = Math.random() < 0.6 ? this.randomSpot(b.spawn) : null;
      }
      goal = b.wanderTo;
    }
    if (!goal) return;

    const dx = goal.x - m.x;
    const dy = goal.y - m.y;
    const d = Math.hypot(dx, dy);
    if (d < 0.1) {
      b.wanderTo = null;
      return;
    }
    const step = Math.min(d, speed * dt);
    const nx = m.x + (dx / d) * step;
    const ny = m.y + (dy / d) * step;
    if (this.monsterCanStep(m, nx, ny)) {
      m.x = nx;
      m.y = ny;
    } else if (this.monsterCanStep(m, nx, m.y)) m.x = nx;
    else if (this.monsterCanStep(m, m.x, ny)) m.y = ny;
    else b.wanderTo = null;
  }

  /** A monster's walking step: the ground must take it, and no รถแห่ wall may be in the way. */
  private monsterCanStep(m: MonsterState, nx: number, ny: number) {
    return this.monsterCanStand(nx, ny) && !this.wallInWay(m, nx, ny);
  }

  /**
   * รถแห่: true when stepping from where the monster is to (nx, ny) walks into or across a burning wall.
   * Every monster is stopped, bosses too (they just aren't thrown back); one already inside the fire may walk out.
   */
  private wallInWay(m: MonsterState, nx: number, ny: number) {
    if (!this.walls.length) return false;
    const r = MONSTERS[m.key].size * 0.3;
    for (const w of this.walls) {
      if (w.until <= this.now || !this.mayHit(w.by, m)) continue;
      const ux = w.py;
      const uy = -w.px;
      const along = (nx - w.x) * w.px + (ny - w.y) * w.py;
      if (Math.abs(along) > w.len / 2 + r) continue;
      const before = (m.x - w.x) * ux + (m.y - w.y) * uy;
      const after = (nx - w.x) * ux + (ny - w.y) * uy;
      const half = 0.5 + r;
      // crossing straight over the line in one step
      if (before !== 0 && Math.sign(before) !== Math.sign(after) && Math.abs(before) <= half + 1) return true;
      // stepping into the fire, or deeper into it
      if (Math.abs(after) <= half && Math.abs(after) < Math.abs(before)) return true;
    }
    return false;
  }

  /** Picks a skill the monster can use on `target` now and telegraphs it; false if none fits. */
  private monsterSkillStart(id: string, m: MonsterState, b: Brain, def: MonsterDef, target: PlayerState) {
    const cd = (b.skillCd ??= new Map());
    const d = dist(m.x, m.y, target.x, target.y);
    const ok = (def.skills ?? []).filter((k) => {
      const sk = MONSTER_SKILLS[k];
      if (!sk || (cd.get(k) ?? 0) > this.now) return false;
      if (sk.belowHp && m.hp > def.hp * sk.belowHp) return false;
      if (sk.area === 'self') return d <= sk.radius;
      return d <= (sk.range ?? 9);
    });
    if (!ok.length) return false;
    // the big one first when it is ready, else any
    const pick = ok.find((k) => MONSTER_SKILLS[k].belowHp) ?? ok[Math.floor(Math.random() * ok.length)];
    const sk = MONSTER_SKILLS[pick];
    cd.set(pick, this.now + sk.cooldown);
    b.skillAt = this.now + sk.castMs + rand(2500, 4000);
    const at = sk.area === 'self' ? { x: m.x, y: m.y } : { x: target.x, y: target.y };
    b.casting = { id: pick, x: at.x, y: at.y, target: b.target!, until: this.now + sk.castMs };
    this.broadcast('mcast', { m: id, skill: pick, x: at.x, y: at.y, ms: sk.castMs, to: b.target });
    return true;
  }

  /** The telegraphed skill goes off: every player in the circle (or the chained target) takes the hit. */
  private monsterSkillLands(id: string, m: MonsterState, b: Brain) {
    const cast = b.casting!;
    b.casting = undefined;
    const def = MONSTERS[m.key];
    const sk = MONSTER_SKILLS[cast.id];
    if (!sk || m.dead) return;
    const hits: { p: string; dmg: number }[] = [];
    const victims: string[] = [];
    if (sk.area === 'target') {
      const p = this.state.players.get(cast.target);
      if (p && !p.dead && dist(m.x, m.y, p.x, p.y) <= (sk.range ?? 9) + 1) victims.push(cast.target);
    } else {
      const cx = sk.area === 'self' ? m.x : cast.x;
      const cy = sk.area === 'self' ? m.y : cast.y;
      this.state.players.forEach((p, sid) => {
        if (!p.dead && dist(cx, cy, p.x, p.y) <= sk.radius + 0.3) victims.push(sid);
      });
    }
    let pulled: { p: string; x: number; y: number } | undefined;
    if (sk.leap && victims.length) {
      // the tiger king's pounce: it lands right next to the target, on the side it came from
      const p = this.state.players.get(victims[0])!;
      const dd = dist(m.x, m.y, p.x, p.y) || 1;
      for (const k of [0.9, 0.6, 0.3]) {
        const nx = p.x + ((m.x - p.x) / dd) * k;
        const ny = p.y + ((m.y - p.y) / dd) * k;
        if (this.monsterCanStand(nx, ny)) {
          m.x = nx;
          m.y = ny;
          break;
        }
      }
    }
    for (const sid of victims) {
      const seat = this.seats.get(sid);
      const p = this.state.players.get(sid);
      if (!seat || !p) continue;
      // บูทดีเจ: standing in the DJ's circle stops a monster's (boss's) skill too, one block per hit
      if (this.wardBlocks(sid, p)) {
        hits.push({ p: sid, dmg: 0 });
        continue;
      }
      const mult = elementMult(monsterElement(def)[0], seat.derived.defElement ?? 'neutral', 1);
      const def2 = sk.magic ? seat.derived.def / 2 : seat.derived.def;
      const dmg = mult === 0 ? 0 : Math.max(1, Math.round((def.atk * sk.mult * rand(0.9, 1.1) - def2) * mult * MONSTER_DAMAGE));
      hits.push({ p: sid, dmg });
      if (sk.pull && !p.dead) {
        // dragged in on the chain, right up to the reaper
        const dd = dist(m.x, m.y, p.x, p.y) || 1;
        const nx = m.x + ((p.x - m.x) / dd) * 1.2;
        const ny = m.y + ((p.y - m.y) / dd) * 1.2;
        if (walkable(this.map, nx, ny)) {
          p.x = nx;
          p.y = ny;
          seat.lastMoveAt = this.now;
          this.cancelCast(sid, seat, p);
          seat.client.send('correct', { x: nx, y: ny });
          pulled = { p: sid, x: nx, y: ny };
        }
      }
      if (dmg > 0) this.hurt(sid, seat, p, dmg);
    }
    this.broadcast('mskill', { m: id, skill: cast.id, x: sk.area === 'self' ? m.x : cast.x, y: sk.area === 'self' ? m.y : cast.y, hits, pulled });
  }

  private monsterHit(id: string, m: MonsterState, sid: string, p: PlayerState) {
    const seat = this.seats.get(sid);
    if (!seat) {
      if (isBot(sid)) this.bots?.hurt(sid, id);
      return;
    }
    const def = MONSTERS[m.key];
    if (Math.random() > hitChance(monsterHit(def), seat.derived.flee)) {
      this.broadcast('mhit', { m: id, to: sid, dmg: 0 });
      return;
    }
    // บูทดีเจ: standing in the DJ's circle, a monster's (melee) hit does nothing
    if (this.wardBlocks(sid, p)) {
      this.broadcast('mhit', { m: id, to: sid, dmg: 0, block: true });
      return;
    }
    // a shield buff (ประสานเสียง) eats the hit
    for (const [k, b] of seat.buffs) {
      if (!b.blocks) continue;
      b.blocks--;
      if (b.blocks <= 0) {
        seat.buffs.delete(k);
        seat.client.send('buff', { skill: k, seconds: 0 });
      } else seat.client.send('buff', { skill: k, seconds: (b.until - this.now) / 1000, blocks: b.blocks });
      this.broadcast('mhit', { m: id, to: sid, dmg: 0, block: true });
      return;
    }
    const mult = elementMult(monsterElement(def)[0], seat.derived.defElement ?? 'neutral', 1);
    if (mult === 0) {
      this.broadcast('mhit', { m: id, to: sid, dmg: 0 });
      return;
    }
    let dmg = Math.max(1, Math.round((def.atk * rand(0.85, 1.15) - seat.derived.def) * mult * MONSTER_DAMAGE));
    // Kick Drum: a bassist in the party (on this map) takes part of the hit
    const party = Parties.of(seat.char.id);
    if (party) {
      const ids = new Set(party.members.map((pm) => pm.id));
      for (const [gsid, gs] of this.seats) {
        const gp = this.state.players.get(gsid);
        const pct = [...gs.buffs.values()].reduce((sum, gb) => sum + (gb.guardPct ?? 0), 0);
        if (gsid === sid || !gp || gp.dead || !pct || !ids.has(gs.char.id)) continue;
        const share = Math.min(dmg, Math.round((dmg * Math.min(100, pct)) / 100));
        if (share <= 0) break;
        dmg -= share;
        this.broadcast('mhit', { m: id, to: gsid, dmg: share, guard: sid });
        this.hurt(gsid, gs, gp, share);
        break;
      }
    }
    this.broadcast('mhit', { m: id, to: sid, dmg });
    this.hurt(sid, seat, p, dmg);
    // จังหวะยก: part of the hit goes back into the monster
    const reflect = [...seat.buffs.values()].reduce((sum, rb) => sum + (rb.reflectPct ?? 0), 0);
    const back = Math.round((dmg * reflect) / 100);
    const b = this.brains.get(id);
    if (back > 0 && b && !m.dead) {
      this.broadcast('reflect', { m: id, by: sid, dmg: back });
      this.damageMonster(id, m, b, sid, back);
    }
  }

  /** Takes HP off a player; at 0 they fall. */
  private hurt(sid: string, seat: Seat, p: PlayerState, dmg: number) {
    p.hp = Math.max(0, p.hp - dmg);
    p.sitting = false;
    if (p.hp <= 0 && !p.dead) {
      p.dead = true;
      this.cancelCast(sid, seat, p);
      this.unhide(sid, seat, p);
      this.cancelTrade(seat.trade, 'อีกฝ่ายหมดสติ');
      for (const b of this.brains.values()) if (b.target === sid) b.target = null;
    }
  }

  private killMonster(id: string, m: MonsterState, b: Brain) {
    m.dead = true;
    const def = MONSTERS[m.key];
    if (def.structure) return this.crystalBroken(m, b);
    // Damage is added up per party (a solo player is their own group). Every group that did at least 10%
    // gets a full reward: a solo player keeps it, a party splits it evenly between its members on this map.
    // bots' damage doesn't count: a player who joined in on a bot's monster still gets the reward
    const total = [...b.damage].reduce((s, [sid, v]) => s + (this.seats.has(sid) ? v : 0), 0) || 1;
    const groups = new Map<string, { party?: Party; sids: string[]; dmg: number }>();
    for (const [sid, d] of b.damage) {
      const seat = this.seats.get(sid);
      if (!seat) continue;
      const party = Parties.of(seat.char.id);
      const key = party ? party.id : sid;
      const g = groups.get(key) ?? { party, sids: [], dmg: 0 };
      g.sids.push(sid);
      g.dmg += d;
      groups.set(key, g);
    }
    // the MVP boss: whoever did the most damage gets the MVP banner, for everyone on the map to see
    if (def.mvp) {
      let top = '';
      let most = 0;
      for (const [sid, d] of b.damage) if (d > most && this.state.players.has(sid)) { most = d; top = sid; }
      const seat = top ? this.seats.get(top) : undefined;
      if (seat) {
        this.broadcast('mvp', { sid: top, name: seat.char.name, monster: m.key });
        this.broadcast('system', { text: `👑 ${seat.char.name} ได้รับ MVP จากการปราบ ${def.name}!` });
      }
    }
    b.casting = undefined;
    b.damage.clear();
    b.target = null;
    for (const g of groups.values()) {
      if (g.dmg / total < 0.1) continue;
      if (g.party) this.partyReward(g.party, m.key, new Set(g.sids));
      else this.reward(g.sids[0], m.key);
    }

    this.clock.setTimeout(() => {
      const spot = this.randomSpot(b.spawn);
      Object.assign(m, { x: spot.x, y: spot.y, hp: def.hp, dead: false });
      b.wanderTo = null;
      if (def.boss) this.broadcast('system', { text: `${def.name} ปรากฏตัวขึ้นอีกครั้ง!` });
    }, (b.spawn.respawnSec ?? 8) * 1000);
    if (def.boss) this.broadcast('system', { text: `${def.name} ถูกปราบแล้ว!` });
  }

  /**
   * Even share: one monster's Base EXP, Job EXP and zeny are divided equally between the party members on this
   * map who are still standing; each drop goes to the next member in turn (round-robin). EXP rounds up so
   * nobody gets 0; zeny that doesn't divide evenly goes round the same way as the items.
   */
  private partyReward(party: Party, monster: string, hitters: Set<string>) {
    const def = MONSTERS[monster];
    const ids = new Set(party.members.map((m) => m.id));
    const order = party.members.map((m) => m.id);
    let sharers = [...this.seats.entries()]
      .filter(([sid, s]) => ids.has(s.char.id) && !this.state.players.get(sid)?.dead)
      .sort((a, b) => order.indexOf(a[1].char.id) - order.indexOf(b[1].char.id))
      .map(([sid]) => sid);
    if (!sharers.length) sharers = [...hitters].filter((sid) => this.seats.has(sid)).slice(0, 1);
    if (sharers.length <= 1) {
      if (sharers[0]) this.reward(sharers[0], monster);
      return;
    }
    const n = sharers.length;
    const items = def.drops.filter(([, chance]) => Math.random() < chance).map(([id]) => id);
    const zeny = def.zeny[0] + Math.floor(Math.random() * (def.zeny[1] - def.zeny[0] + 1));
    const shares: RewardShare[] = sharers.map((sid) => ({
      exp: Math.ceil(def.exp / n), jobExp: Math.ceil(def.jobExp / n), zeny: Math.floor(zeny / n), items: [],
      quest: hitters.has(sid) && questCounts(def),
    }));
    for (let i = 0; i < zeny % n; i++) shares[Parties.rotate(party, n)].zeny++;
    const names = sharers.map((sid) => this.seats.get(sid)!.char.name);
    for (const item of items) {
      const who = Parties.rotate(party, n);
      shares[who].items.push(item);
      // everyone sees who got what
      for (const [i, sid] of sharers.entries()) {
        if (i !== who) this.seats.get(sid)!.client.send('system', { text: `[ปาร์ตี้] ${names[who]} ได้รับ ${ITEMS[item]?.name ?? item}` });
      }
    }
    sharers.forEach((sid, i) => this.reward(sid, monster, shares[i], n));
  }

  /** Gives one player a kill: the whole monster (rolled by the database), or their party share. */
  private async reward(sid: string, monster: string, share?: RewardShare, sharedBy = 1) {
    const seat = this.seats.get(sid);
    const p = this.state.players.get(sid);
    if (!seat || !p) return;
    try {
      const before = seat.char.job_quest ?? -1;
      const r = share
        ? await MapRoom.db.grantReward(seat.userId, seat.char.id, share)
        : await MapRoom.db.reportKill(seat.userId, seat.char.id, monster);
      seat.char = { ...r.character };
      if (r.drops.length) seat.inv = (await MapRoom.db.reload(seat.userId, seat.char.id)).inv;
      this.applyDerived(seat, p);
      if (r.leveledUp) {
        p.hp = p.maxHp;
        p.sp = p.maxSp;
        this.broadcast('fx', { kind: 'levelup', to: sid });
        this.broadcast('system', { text: `${seat.char.name} เลเวลอัปเป็น Base Lv ${seat.char.level}!` });
      }
      if (r.jobLeveledUp) this.broadcast('fx', { kind: 'joblevelup', to: sid });
      const q = seat.char.job_quest ?? -1;
      if (q >= 0 && q !== before) {
        seat.client.send('system', {
          text: q >= JOB_CHANGE.kills ? 'เควสเปลี่ยนอาชีพสำเร็จ! กลับไปหาครูแนะแนวอาชีพที่เมืองเมโลเดีย (มือกลองไปหาครูกลองที่เมืองทะเลทรายตะโพน)' : `เควสเปลี่ยนอาชีพ: ${q} / ${JOB_CHANGE.kills}`,
        });
      }
      seat.client.send('reward', {
        monster, exp: r.exp, jobExp: r.jobExp, zeny: r.zeny, drops: r.drops, leveledUp: r.leveledUp, jobLeveledUp: r.jobLeveledUp,
        shared: sharedBy,
      });
      seat.client.send('sync', { character: seat.char, inventory: seat.inv });
    } catch (e) {
      seat.client.send('error', { text: `บันทึกผลไม่ได้: ${(e as Error).message}` });
    }
  }

  /** Runs a party action for this player; a refusal goes back as an error toast. */
  private party(c: Client, fn: (charId: string) => void) {
    const seat = this.seats.get(c.sessionId);
    if (!seat) return;
    try {
      fn(seat.char.id);
    } catch (e) {
      c.send('error', { text: (e as Error).message });
    }
  }

  private regen() {
    this.state.players.forEach((p, sid) => {
      const seat = this.seats.get(sid);
      if (!seat || p.dead) return;
      const overweight = seat.derived.weight >= seat.derived.maxWeight * 0.9;
      if (overweight) return;
      // ลูกส่ง (buff) and Arpeggio (passive) make HP come back faster, and keep it coming back in a fight
      let regenPct = [...seat.buffs.values()].reduce((sum, b) => sum + (b.regenPct ?? 0), 0);
      for (const [id, lv] of Object.entries(seat.char.skills ?? {})) regenPct += (SKILLS[id]?.passive?.regenPct ?? 0) * lv;
      // เพลงรัก (passive) and ทำนองผ่อนคลาย (buff): SP comes back faster, and its extra part keeps coming in a fight
      let spRegenPct = [...seat.buffs.values()].reduce((sum, b) => sum + (b.spRegenPct ?? 0), 0);
      for (const [id, lv] of Object.entries(seat.char.skills ?? {})) spRegenPct += (SKILLS[id]?.passive?.spRegenPct ?? 0) * lv;
      const hpTick = p.maxHp * 0.01 + seat.char.vit / 5;
      const spTick = 1 + seat.char.int / 6;
      const fighting = [...this.brains.values()].some((b) => b.target === sid) || (seat.pvpHitAt !== undefined && this.now - seat.pvpHitAt < 6000);
      if (fighting) {
        if (regenPct > 0) p.hp = Math.min(p.maxHp, p.hp + Math.ceil((hpTick * regenPct) / 100));
        if (spRegenPct > 0) p.sp = Math.min(p.maxSp, p.sp + Math.ceil((spTick * spRegenPct) / 100));
        return;
      }
      const boost = (this.map.safe ? 3 : 1) * (p.sitting ? 4 : 1); // sitting: 4x (was 2x, +100%)
      p.hp = Math.min(p.maxHp, p.hp + Math.ceil(hpTick * boost * (1 + regenPct / 100)));
      p.sp = Math.min(p.maxSp, p.sp + Math.ceil(spTick * boost * (1 + spRegenPct / 100)));
    });
  }

  // ------------------------------------------------------------ helpers

  /** The buff a skill gives at `lv` (aspd/def for 'buff', stats/shield for the keyboardist's buffs). */
  private buffFor(skill: SkillDef, lv: number, sec = skill.buff!.durationSec): SeatBuff {
    const blocks = buffBlocks(skill, lv);
    return {
      until: this.now + sec * 1000,
      ...(skill.buff!.aspdPct ? { aspdPct: skill.buff!.aspdPct * lv } : {}),
      ...(skill.buff!.def ? { def: skill.buff!.def * lv } : {}),
      ...(skill.buff!.hitPct ? { hitPct: skill.buff!.hitPct * lv } : {}),
      ...(skill.buff!.fleePct ? { fleePct: skill.buff!.fleePct * lv } : {}),
      ...(skill.buff!.reflectPct ? { reflectPct: skill.buff!.reflectPct * lv } : {}),
      ...(skill.buff!.regenPct ? { regenPct: skill.buff!.regenPct * lv } : {}),
      ...(skill.buff!.spRegenPct ? { spRegenPct: skill.buff!.spRegenPct * lv } : {}),
      ...(skill.buff!.guardPct ? { guardPct: skill.buff!.guardPct * lv } : {}),
      ...(skill.buff!.stealth ? { stealth: true } : {}),
      ...(skill.buff!.stats ? { stats: buffStats(skill, lv) } : {}),
      ...(blocks > 0 ? { blocks } : {}),
    };
  }

  private applyDerived(seat: Seat, p: PlayerState) {
    const buffs: Buffs = { aspdPct: 0, def: 0, hitPct: 0, fleePct: 0 };
    const stats: Buffs['stats'] = {};
    let hidden = false;
    for (const b of seat.buffs.values()) {
      buffs.aspdPct! += b.aspdPct ?? 0;
      buffs.def! += b.def ?? 0;
      buffs.hitPct! += b.hitPct ?? 0;
      buffs.fleePct! += b.fleePct ?? 0;
      if (b.stealth) hidden = true;
      if (b.endow) buffs.endow = b.endow;
      for (const k of STAT_KEYS) if (b.stats?.[k]) stats[k] = (stats[k] ?? 0) + b.stats[k]!;
    }
    if (Object.keys(stats).length) buffs.stats = stats;
    const mount = mountOf(seat.inv);
    if (!mount) seat.riding = false;
    buffs.ride = !!seat.riding;
    seat.derived = derive(seat.char, seat.inv, buffs);
    p.level = seat.char.level;
    p.cls = seat.char.cls;
    p.maxHp = seat.derived.maxHp;
    p.maxSp = seat.derived.maxSp;
    if (p.hidden && !hidden) this.broadcast('fx', { kind: 'reveal', to: seat.client.sessionId });
    p.hidden = hidden;
    p.hp = Math.min(p.hp, p.maxHp);
    p.sp = Math.min(p.sp, p.maxSp);
    p.head = seat.inv.find((i) => i.equipped && ITEMS[i.item_id]?.type === 'head')?.item_id ?? '';
    p.weapon = seat.inv.find((i) => i.equipped && ITEMS[i.item_id]?.type === 'weapon')?.item_id ?? '';
    p.ear = seat.inv.find((i) => i.equipped && ITEMS[i.item_id]?.type === 'earring')?.item_id ?? '';
    p.glasses = seat.inv.find((i) => i.equipped && ITEMS[i.item_id]?.type === 'glasses')?.item_id ?? '';
    p.mount = seat.riding && mount ? mount : '';
    const armor = seat.inv.find((i) => i.equipped && ITEMS[i.item_id]?.type === 'armor')?.item_id;
    p.body = outfitOf(armor) ? armor! : '';
    seat.client.send('derived', { derived: seat.derived });
  }

  private async resync(seat: Seat) {
    const { char, inv } = await MapRoom.db.reload(seat.userId, seat.char.id);
    seat.char = char;
    seat.inv = inv;
    this.fitShop(seat.client.sessionId, seat);
    const p = this.state.players.get(seat.client.sessionId);
    if (p) this.applyDerived(seat, p);
    seat.client.send('sync', { character: seat.char, inventory: seat.inv });
  }

  private save(seat: Seat, p: PlayerState) {
    if (p.dead) {
      return MapRoom.db.saveState(seat.userId, seat.char.id, {
        hp: Math.ceil(p.maxHp / 2), sp: p.sp, map: 'town', x: getMap('town').spawn.x, y: getMap('town').spawn.y,
      });
    }
    return MapRoom.db.saveState(seat.userId, seat.char.id, { hp: p.hp, sp: p.sp, map: this.map.id, x: p.x, y: p.y });
  }

  private async saveAll() {
    await Promise.all(
      [...this.seats.entries()].map(([sid, seat]) => {
        const p = this.state.players.get(sid);
        return p ? this.save(seat, p).catch(() => {}) : undefined;
      }),
    );
  }

  private monsterCanStand(x: number, y: number) {
    const tx = Math.floor(x);
    const ty = Math.floor(y);
    if (tx < 1 || ty < 1 || tx >= this.map.w - 1 || ty >= this.map.h - 1 || this.map.blocked[ty][tx]) return false;
    // keep monsters away from portals so arrivals are safe
    return !this.map.portals.some((pt) => dist(x, y, pt.x, pt.y) < 5);
  }

  private randomSpot(s: SpawnDef) {
    const [x0, y0, x1, y1] = s.area;
    for (let i = 0; i < 50; i++) {
      const x = rand(x0, x1);
      const y = rand(y0, y1);
      if (this.monsterCanStand(x, y)) return { x: Math.floor(x) + 0.5, y: Math.floor(y) + 0.5 };
    }
    return { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
  }
}
