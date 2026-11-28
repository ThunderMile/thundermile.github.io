const minute = 60_000;
const dayLength = 24 * 60 * minute;
const chinaOffset = 8 * 60 * minute;
const reportKey = "qqDailyReport";
const rotationKey = "qqSongRotation";

function startOfReportDay(now) {
  return Math.floor((now + chinaOffset) / dayLength) * dayLength - chinaOffset;
}

function reportSongs(items) {
  const songs = new Map();
  for (const item of items) {
    const track = typeof item?.songName === "string" && item.songName.trim();
    const artist = typeof item?.singerName === "string" && item.singerName.trim();
    if (!track || !artist || track.length > 120 || artist.length > 120) continue;
    const key = `${track}\0${artist}`.normalize("NFC").toLowerCase();
    songs.set(key, { key, track, artist });
  }
  return [...songs.values()];
}

export class QQMusic {
  constructor(env, storage, { fetchReport = fetch, clock = Date.now, random = Math.random } = {}) {
    this.key = env.QQMUSIC_API_KEY;
    this.storage = storage;
    this.fetchReport = fetchReport;
    this.clock = clock;
    this.random = random;
  }

  async selection() {
    if (!this.key) return null;
    const now = this.clock();
    const day = startOfReportDay(now);
    const window = Math.floor(now / (5 * minute));
    return this.storage.transaction(async txn => {
      if (await txn.getAlarm() === null) await txn.setAlarm(now);
      const report = await txn.get(reportKey);
      if (report?.day !== day || !report.songs.length) return null;
      const previous = await txn.get(rotationKey);
      const previousKey = previous?.song?.key ?? previous?.key;
      let song = previous?.window === window ? previous.song ?? report.songs.find(item => item.key === previousKey) : null;
      if (!song) {
        const choices = report.songs.length > 1 ? report.songs.filter(item => item.key !== previousKey) : report.songs;
        song = choices[Math.floor(this.random() * choices.length)];
        await txn.put(rotationKey, { window, song });
      }
      return { track: song.track, artist: song.artist, expiresAt: day + dayLength };
    });
  }

  async refresh() {
    if (!this.key) return;
    const now = this.clock();
    const day = startOfReportDay(now);
    const rollover = day + dayLength;
    await this.storage.setAlarm(Math.min(now + 15 * minute, rollover));
    try {
      const fetchReport = this.fetchReport;
      const response = await fetchReport("https://a.y.qq.com/me/report", {
        method: "POST",
        headers: { Authorization: `Bearer ${this.key}`, "Content-Type": "application/json" },
        body: JSON.stringify({ params: { timeKey: "d", startTime: day / 1000 }, comm: { skill_version: "0.0.3" } }),
        redirect: "manual",
        signal: AbortSignal.timeout(8000)
      });
      if (!response.ok) {
        console.warn("QQ Music daily report HTTP status", response.status);
        throw new Error();
      }
      const { ret, sub_ret: subRet, dayData } = await response.json();
      if ((ret != null && ret !== 0) || (subRet != null && subRet !== 0)) {
        console.warn("QQ Music daily report result codes", Number.isInteger(ret) ? ret : null, Number.isInteger(subRet) ? subRet : null);
        throw new Error();
      }
      const items = dayData?.songListen ?? [];
      if (!Array.isArray(items)) throw new Error();
      const songs = reportSongs(items);
      if (startOfReportDay(this.clock()) === day) await this.storage.put(reportKey, { day, songs });
      console.info("QQ Music daily report received", new Date(day + chinaOffset).toISOString().slice(0, 10), songs.length);
    } catch (error) {
      console.warn("QQ Music daily report will retry", error.name);
      await this.storage.setAlarm(Math.min(now + 5 * minute, rollover));
    }
  }
}
