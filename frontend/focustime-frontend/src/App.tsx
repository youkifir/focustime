import { useEffect, useState } from 'react';
import { BarChart, Bar, Cell, XAxis, YAxis, Tooltip, ResponsiveContainer } from 'recharts';
import type { FocusSession } from './models/FocusSession';

// ─── Утилиты ────────────────────────────────────────────────────────────────

const formatMinutes = (totalMinutes: number): string => {
  const roundedMinutes = Math.round(totalMinutes);
  if (roundedMinutes < 60) return `${roundedMinutes}м`;
  const hours = Math.floor(roundedMinutes / 60);
  const minutes = roundedMinutes % 60;
  return minutes > 0 ? `${hours}ч ${minutes}м` : `${hours}ч`;
};

// Backend отдаёт UTC без 'Z' — добавляем
const parseUtcDate = (value: string): Date =>
  new Date(value.endsWith('Z') ? value : `${value}Z`);

const getDateKey = (date: Date): string => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

// Распределяет длинную сессию по часовым слотам.
// Например: startTime=10:30, duration=90мин → 30мин в слот 10, 60мин в слот 11
const distributeSessionByHour = (
  session: FocusSession,
  buckets: number[]
) => {
  const startMs = parseUtcDate(session.startTime).getTime();
  const durationMs = session.durationInSeconds * 1000;
  const endMs = startMs + durationMs;

  let cursor = startMs;
  while (cursor < endMs) {
    const hour = new Date(cursor).getHours();
    // Конец текущего часового слота
    const slotEnd = new Date(cursor);
    slotEnd.setMinutes(60, 0, 0);
    const slotEndMs = Math.min(slotEnd.getTime(), endMs);

    buckets[hour] += (slotEndMs - cursor) / 60000; // миллисекунды → минуты
    cursor = slotEndMs;
  }
};

type QuickFilter = 'today' | 'yesterday' | 'week' | 'all' | 'custom';
const OTHER_LABEL = 'Другое';

// ─── Компонент ──────────────────────────────────────────────────────────────

function App() {
  const [sessions, setSessions] = useState<FocusSession[]>([]);
  const [minMinutes, setMinMinutes] = useState<number>(0);
  const [selectedApp, setSelectedApp] = useState<string | null>(null);
  const [quickFilter, setQuickFilter] = useState<QuickFilter>('today');
  const [customDate, setCustomDate] = useState<string>('');
  const [windowSearch, setWindowSearch] = useState<string>('');

  useEffect(() => {
    const loadData = () => {
      fetch('api/stats')
        .then(res => res.json())
        .then(data => setSessions(data))
        .catch(err => console.error('Ошибка загрузки данных:', err));
    };
    loadData();
    const interval = setInterval(loadData, 10000);
    return () => clearInterval(interval);
  }, []);

  // ── Фильтрация по дате ──
  const now = new Date();
  const todayKey = getDateKey(now);
  const yesterdayKey = getDateKey(new Date(now.getTime() - 86400000));
  const weekAgo = new Date(now.getTime() - 7 * 86400000);

  const filteredSessions = sessions.filter(session => {
    const d = parseUtcDate(session.startTime);
    switch (quickFilter) {
      case 'today': return getDateKey(d) === todayKey;
      case 'yesterday': return getDateKey(d) === yesterdayKey;
      case 'week': return d >= weekAgo;
      case 'custom': return customDate ? getDateKey(d) === customDate : true;
      default: return true;
    }
  });

  // ── Агрегация по приложениям ──
  const tempGrouped: Record<string, number> = {};
  let totalMinutesAllApps = 0;

  filteredSessions.forEach(session => {
    const minutes = session.durationInSeconds / 60;
    totalMinutesAllApps += minutes;
    tempGrouped[session.processName] = (tempGrouped[session.processName] || 0) + minutes;
  });

  const allApps = Object.keys(tempGrouped)
    .map(key => ({ name: key, minutes: tempGrouped[key] }))
    .sort((a, b) => b.minutes - a.minutes);

  const mainApps = allApps.filter(a => a.minutes >= minMinutes);
  const otherApps = allApps.filter(a => a.minutes < minMinutes);
  const otherMinutesSum = otherApps.reduce((sum, a) => sum + a.minutes, 0);

  const chartData = [
    ...mainApps.map(a => ({ name: a.name, minutes: Math.round(a.minutes) })),
    ...(otherApps.length > 0
      ? [{ name: OTHER_LABEL, minutes: Math.round(otherMinutesSum) }]
      : []),
  ];

  // ── Детализация окон ──
  const windowData = selectedApp && selectedApp !== OTHER_LABEL
    ? (() => {
      const tmp: Record<string, number> = {};
      filteredSessions
        .filter(s => s.processName === selectedApp)
        .forEach(s => {
          const title = s.windowTitle || 'Без заголовка';
          tmp[title] = (tmp[title] || 0) + s.durationInSeconds / 60;
        });
      return Object.keys(tmp)
        .map(key => ({ title: key, minutes: tmp[key] }))
        .sort((a, b) => b.minutes - a.minutes);
    })()
    : [];

  const filteredWindowData = windowSearch.trim()
    ? windowData.filter(w =>
      w.title.toLowerCase().includes(windowSearch.toLowerCase())
    )
    : windowData;

  // ── Топ-5 ──
  const top5 = allApps.slice(0, 5);
  const top5Max = top5.length > 0 ? top5[0].minutes : 0;

  // ── Активность по часам (с правильным распределением) ──
  const hourlyMinutes: number[] = Array(24).fill(0);
  filteredSessions.forEach(s => distributeSessionByHour(s, hourlyMinutes));
  const hourlyData = hourlyMinutes.map((minutes, hour) => ({
    hour: String(hour).padStart(2, '0'),
    minutes: Math.round(minutes),
  }));
  const currentHour = now.getHours();

  // ── Streak: дней подряд ──
  const allDateKeys = [...new Set(
    sessions.map(s => getDateKey(parseUtcDate(s.startTime)))
  )].sort().reverse();

  let streak = 0;
  let checkKey = todayKey;
  for (const key of allDateKeys) {
    if (key === checkKey) {
      streak++;
      const d = new Date(checkKey);
      d.setDate(d.getDate() - 1);
      checkKey = getDateKey(d);
    } else {
      break;
    }
  }

  // ── Итоговые метрики ──
  const totalApps = allApps.length;
  const topApp = allApps.length > 0 ? allApps[0].name : '—';
  const topAppTimeFormatted = allApps.length > 0 ? formatMinutes(allApps[0].minutes) : '0м';

  const filterButtons: { key: QuickFilter; label: string }[] = [
    { key: 'today', label: 'Сегодня' },
    { key: 'yesterday', label: 'Вчера' },
    { key: 'week', label: '7 дней' },
    { key: 'all', label: 'Всё время' },
  ];

  return (
    <div className="min-h-screen bg-[#0b0c10] text-slate-200 antialiased selection:bg-cyan-500 selection:text-slate-900">
      <div className="max-w-6xl mx-auto px-6 py-10">

        {/* ХЕДЕР */}
        <header className="flex flex-wrap justify-between items-center gap-4 mb-8 animate-fadeIn">
          <div>
            <h1 className="text-3xl font-bold tracking-tight text-white">FocusTime</h1>
            <p className="text-sm text-slate-500 mt-1">Аналитика рабочего времени</p>
          </div>
          <div className="flex items-center gap-2 bg-[#13141a] px-3 py-1.5 rounded-full border border-slate-800/60">
            <span className="w-2 h-2 bg-emerald-500 rounded-full inline-block animate-pulse shadow-[0_0_8px_#10b981]"></span>
            <span className="text-xs text-emerald-500 font-mono font-medium tracking-wider">LIVE</span>
          </div>
        </header>

        {/* ФИЛЬТР ПО ДАТЕ */}
        <section className="flex flex-wrap items-center gap-2 mb-6 animate-fadeIn" style={{ animationDelay: '40ms' }}>
          {filterButtons.map(btn => (
            <button
              key={btn.key}
              onClick={() => { setQuickFilter(btn.key); setSelectedApp(null); }}
              className={`text-sm font-medium px-4 py-2 rounded-lg border transition-all duration-200 ${quickFilter === btn.key
                ? 'bg-cyan-500/10 border-cyan-500/50 text-cyan-400'
                : 'bg-[#13141a] border-slate-800/60 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                }`}
            >
              {btn.label}
            </button>
          ))}
          <input
            type="date"
            value={customDate}
            max={todayKey}
            onChange={e => { setCustomDate(e.target.value); setQuickFilter('custom'); setSelectedApp(null); }}
            className={`text-sm font-medium px-3 py-2 rounded-lg border bg-[#13141a] transition-all duration-200 [color-scheme:dark] ${quickFilter === 'custom'
              ? 'border-cyan-500/50 text-cyan-400'
              : 'border-slate-800/60 text-slate-400 hover:border-slate-700'
              }`}
          />
        </section>

        {/* МЕТРИКИ */}
        <section className="grid grid-cols-2 sm:grid-cols-5 gap-4 mb-6 animate-fadeIn" style={{ animationDelay: '80ms' }}>
          {[
            { label: 'Всего сессий', value: filteredSessions.length, mono: true },
            { label: 'Время за монитором', value: formatMinutes(totalMinutesAllApps), mono: true },
            { label: 'Активных процессов', value: totalApps, mono: true },
            { label: `Streak`, value: `${streak}д`, mono: true, sub: 'дней подряд' },
          ].map(card => (
            <div key={card.label} className="bg-[#13141a] border border-slate-800/60 rounded-xl p-5 hover:border-slate-700/60 hover:-translate-y-0.5 transition-all duration-200">
              <div className="text-xs font-semibold text-slate-500 tracking-wider uppercase mb-2">{card.label}</div>
              <div className={`text-2xl font-bold ${card.mono ? 'font-mono' : ''} text-white`}>{card.value}</div>
              {card.sub && <div className="text-xs text-slate-600 mt-1">{card.sub}</div>}
            </div>
          ))}
          <div className="bg-[#13141a] border border-slate-800/60 rounded-xl p-5 hover:border-slate-700/60 hover:-translate-y-0.5 transition-all duration-200 overflow-hidden">
            <div className="text-xs font-semibold text-slate-500 tracking-wider uppercase mb-2">Фокус дня</div>
            <div className="text-lg font-bold text-cyan-400 truncate mb-1">{topApp}</div>
            <div className="text-xs text-slate-500 font-mono">{topAppTimeFormatted}</div>
          </div>
        </section>

        {totalApps === 0 ? (
          <section className="bg-[#13141a] border border-slate-800/60 rounded-xl p-10 text-center animate-fadeIn" style={{ animationDelay: '120ms' }}>
            <div className="text-slate-400 font-medium mb-1">Нет данных за выбранный период</div>
            <div className="text-sm text-slate-600">Попробуйте выбрать другой день или диапазон</div>
          </section>
        ) : (
          <>
            {/* УПРАВЛЕНИЕ */}
            <section className="bg-[#13141a] border border-slate-800/60 rounded-xl p-5 mb-4 flex flex-col sm:flex-row items-start sm:items-center gap-4 animate-fadeIn" style={{ animationDelay: '120ms' }}>
              <label htmlFor="filter-slider" className="text-sm text-slate-300 whitespace-nowrap">
                Группировать короче:{' '}
                <span className="font-mono font-bold text-cyan-400">{minMinutes.toFixed(1)}м</span>
              </label>
              <input
                id="filter-slider"
                type="range" min="0" max="10" step="0.5"
                value={minMinutes}
                onChange={e => setMinMinutes(parseFloat(e.target.value))}
                className="w-full h-1 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-cyan-400"
              />
            </section>

            {/* ОСНОВНОЙ ГРАФИК + ТОП-5 */}
            <section className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-4 animate-fadeIn" style={{ animationDelay: '160ms' }}>
              <div className="lg:col-span-2 bg-[#13141a] border border-slate-800/60 rounded-xl p-6">
                <div className="h-[360px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartData} margin={{ top: 10, right: 10, left: -25, bottom: 5 }}>
                      <defs>
                        <linearGradient id="barGradient" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#06b6d4" stopOpacity={0.95} />
                          <stop offset="100%" stopColor="#4f46e5" stopOpacity={0.95} />
                        </linearGradient>
                        <linearGradient id="otherGradient" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#475569" stopOpacity={0.9} />
                          <stop offset="100%" stopColor="#1e293b" stopOpacity={0.9} />
                        </linearGradient>
                      </defs>
                      <XAxis dataKey="name" stroke="#334155" tick={{ fill: '#64748b', fontSize: 12 }} tickLine={false} dy={10} />
                      <YAxis stroke="#334155" tick={{ fill: '#64748b', fontSize: 12, fontFamily: 'monospace' }} tickLine={false} dx={-5} />
                      <Tooltip
                        cursor={{ fill: '#1e1f29', opacity: 0.4 }}
                        contentStyle={{
                          backgroundColor: '#1e2030',
                          borderColor: '#475569',
                          borderRadius: '8px',
                          color: '#f1f5f9',
                          fontSize: '13px',
                          boxShadow: '0 4px 24px rgba(0,0,0,0.5)',
                        }}
                        labelStyle={{ color: '#94a3b8', marginBottom: '4px', fontWeight: 600 }}
                        itemStyle={{ color: '#22d3ee', fontFamily: 'monospace' }}
                        formatter={(value: number) => [formatMinutes(value), 'Время']}
                      />
                      <Bar dataKey="minutes" radius={[4, 4, 0, 0]} className="cursor-pointer">
                        {chartData.map((entry, index) => {
                          const isOther = entry.name === OTHER_LABEL;
                          const isSelected = selectedApp === entry.name;
                          const isNothingSelected = selectedApp === null;
                          return (
                            <Cell
                              key={`cell-${index}`}
                              fill={isOther ? 'url(#otherGradient)' : 'url(#barGradient)'}
                              opacity={isNothingSelected || isSelected ? 1 : 0.3}
                              onClick={() => {
                                if (!isOther) {
                                  setSelectedApp(selectedApp === entry.name ? null : entry.name);
                                  setWindowSearch('');
                                }
                              }}
                              className={`transition-all duration-300 ${!isOther ? 'cursor-pointer' : 'cursor-default'}`}
                              strokeWidth={2}
                            />
                          );
                        })}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* ТОП-5 */}
              <div className="bg-[#13141a] border border-slate-800/60 rounded-xl p-6">
                <h3 className="text-sm font-semibold text-slate-400 uppercase tracking-wider mb-4">Топ-5 приложений</h3>
                <div className="flex flex-col gap-4">
                  {top5.map((app, index) => {
                    const pct = totalMinutesAllApps > 0
                      ? ((app.minutes / totalMinutesAllApps) * 100).toFixed(1)
                      : '0';
                    return (
                      <div key={app.name}>
                        <div className="flex justify-between items-baseline mb-1.5">
                          <span className="text-sm text-slate-300 truncate max-w-[65%]">
                            <span className="text-slate-600 font-mono text-xs mr-2">{index + 1}</span>
                            {app.name}
                          </span>
                          <div className="text-right">
                            <span className="text-xs font-mono text-slate-500 block">{formatMinutes(app.minutes)}</span>
                            <span className="text-xs font-mono text-slate-600">{pct}%</span>
                          </div>
                        </div>
                        <div className="h-1.5 w-full bg-slate-800/60 rounded-full overflow-hidden">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-cyan-500 to-indigo-600 transition-all duration-700"
                            style={{ width: `${top5Max > 0 ? (app.minutes / top5Max) * 100 : 0}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </section>

            {/* АКТИВНОСТЬ ПО ЧАСАМ (исправленное распределение) */}
            <section className="bg-[#13141a] border border-slate-800/60 rounded-xl p-6 mb-4 animate-fadeIn" style={{ animationDelay: '200ms' }}>
              <h3 className="text-sm font-semibold text-slate-400 uppercase tracking-wider mb-4">Активность по часам</h3>
              <div className="h-[140px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={hourlyData} margin={{ top: 0, right: 5, left: -30, bottom: 0 }}>
                    <XAxis
                      dataKey="hour"
                      stroke="#334155"
                      tick={{ fill: '#64748b', fontSize: 10, fontFamily: 'monospace' }}
                      tickLine={false}
                      interval={1}
                    />
                    <YAxis
                      stroke="#334155"
                      tick={{ fill: '#64748b', fontSize: 10, fontFamily: 'monospace' }}
                      tickLine={false}
                    />
                    <Tooltip
                      cursor={{ fill: '#1e1f29', opacity: 0.4 }}
                      contentStyle={{
                        backgroundColor: '#1e2030',
                        borderColor: '#475569',
                        borderRadius: '8px',
                        color: '#f1f5f9',
                        fontSize: '13px',
                        boxShadow: '0 4px 24px rgba(0,0,0,0.5)',
                      }}
                      labelStyle={{ color: '#94a3b8', marginBottom: '4px', fontWeight: 600 }}
                      itemStyle={{ color: '#22d3ee', fontFamily: 'monospace' }}
                      labelFormatter={label => `${label}:00 – ${label}:59`}
                      formatter={(value: number) => [formatMinutes(value), 'Время']}
                    />
                    <Bar dataKey="minutes" radius={[3, 3, 0, 0]}>
                      {hourlyData.map((entry, index) => (
                        <Cell
                          key={`hour-cell-${index}`}
                          fill={index === currentHour && quickFilter === 'today' ? '#22d3ee' : '#334155'}
                          opacity={entry.minutes > 0 ? 1 : 0.2}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>

            {/* ДЕТАЛИЗАЦИЯ ОКОН */}
            {selectedApp && (
              <section className="bg-[#13141a] border border-slate-800/60 rounded-xl p-6 animate-fadeIn">
                <div className="flex flex-wrap justify-between items-center gap-4 mb-4">
                  <div>
                    <h3 className="text-lg font-bold text-white">
                      Детализация: <span className="text-cyan-400">{selectedApp}</span>
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {windowData.length} уникальных окон
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      placeholder="Поиск по заголовку..."
                      value={windowSearch}
                      onChange={e => setWindowSearch(e.target.value)}
                      className="text-sm bg-slate-800/60 border border-slate-700/50 text-slate-300 placeholder-slate-600 px-3 py-1.5 rounded-lg focus:outline-none focus:border-cyan-500/50 transition-colors w-48"
                    />
                    <button
                      onClick={() => { setSelectedApp(null); setWindowSearch(''); }}
                      className="text-xs bg-slate-800 hover:bg-slate-700 text-slate-300 px-3 py-1.5 rounded-lg border border-slate-700/50 transition-colors"
                    >
                      Закрыть
                    </button>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-800 text-xs font-semibold text-slate-500 uppercase tracking-wider">
                        <th className="py-3 px-4">Заголовок окна</th>
                        <th className="py-3 px-4 text-right w-24">Время</th>
                        <th className="py-3 px-4 text-right w-16">%</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/40 text-sm text-slate-300">
                      {filteredWindowData.length === 0 ? (
                        <tr>
                          <td colSpan={3} className="py-6 text-center text-slate-600">Ничего не найдено</td>
                        </tr>
                      ) : (
                        filteredWindowData.map((item, index) => {
                          const pct = totalMinutesAllApps > 0
                            ? ((item.minutes / totalMinutesAllApps) * 100).toFixed(1)
                            : '0';
                          return (
                            <tr key={index} className="hover:bg-slate-800/20 transition-colors group">
                              <td className="py-3 px-4 font-medium max-w-xl truncate text-slate-200 group-hover:text-white">
                                {item.title}
                              </td>
                              <td className="py-3 px-4 text-right font-mono text-slate-400 group-hover:text-cyan-400 whitespace-nowrap">
                                {formatMinutes(item.minutes)}
                              </td>
                              <td className="py-3 px-4 text-right font-mono text-slate-600 text-xs">
                                {pct}%
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
          </>
        )}

      </div>
    </div>
  );
}

export default App;
