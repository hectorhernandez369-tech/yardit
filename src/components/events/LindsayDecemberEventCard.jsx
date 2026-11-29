import React from 'react';
import { CalendarDays, Clock3, MapPin, Snowflake, Sparkles } from 'lucide-react';
import { getLindsayDecemberEvent } from '@/lib/lindsayDecemberEvents';

function fmtTime(value) {
  if (!value) return '';
  const [hours, minutes] = value.split(':').map(Number);
  if (!Number.isFinite(hours)) return '';
  return (hours % 12 || 12) + (minutes ? ':' + String(minutes).padStart(2, '0') : '') + (hours >= 12 ? ' PM' : ' AM');
}
export default function LindsayDecemberEventCard({ listing, compact = false }) {
  const config = getLindsayDecemberEvent(listing);
  if (!config) return null;
  const date = listing.event_start_date || listing.selectedRangeStartDate || listing.startDateTime?.slice(0, 10);
  const dateLabel = date ? new Date(date + 'T12:00:00').toLocaleDateString('en-US', {weekday: 'long', month: 'long', day: 'numeric', year: 'numeric'}) : config.short;
  const timed = [fmtTime(listing.event_start_time), fmtTime(listing.event_end_time)].filter(Boolean);
  const dateAndTime = timed.length ? timed.join(' – ') : config.short;
  const tentative = config.theme === 'tree' || config.theme === 'santa';
  return <section className={'relative isolate overflow-hidden rounded-xl border-2 border-[#eac96e] bg-[#0d3c31] text-[#fff5db] shadow-[0_8px_24px_rgba(0,0,0,.25)] ' + (compact ? 'p-3' : 'p-5 sm:p-6')}>
    <div aria-hidden="true" className="pointer-events-none absolute -right-7 -top-7 text-[#fff0b5]/15"><Snowflake size={compact ? 90 : 160}/></div>
    <div aria-hidden="true" className="pointer-events-none absolute bottom-2 right-3 text-[#ffe1a8]/15"><Sparkles size={compact ? 42 : 64}/></div>
    <div className="relative flex items-start gap-3">
      <img src={config.icon} alt="" className={compact ? 'h-14 w-14 shrink-0 object-contain' : 'h-20 w-20 shrink-0 object-contain sm:h-24 sm:w-24'} />
      <div className="min-w-0">
        <p className="text-[10px] font-black uppercase tracking-[.18em] text-[#f4d477]">Lindsay December · Christmas Events</p>
        <h2 className={'mt-1 font-black leading-tight tracking-tight text-white ' + (compact ? 'text-base' : 'text-2xl sm:text-3xl')}>{listing.event_name || listing.title}</h2>
      </div>
    </div>
    <div className={'relative mt-3 space-y-1.5 text-[#ffedce] ' + (compact ? 'text-[11px]' : 'text-sm')}>
      <p className="flex items-start gap-2"><CalendarDays className="mt-0.5 h-4 w-4 shrink-0 text-[#f4d477]"/>{dateLabel}</p>
      <p className="flex items-start gap-2"><Clock3 className="mt-0.5 h-4 w-4 shrink-0 text-[#f4d477]"/>{dateAndTime}{tentative ? ' · Ending time tentative' : ''}</p>
      <p className="flex items-start gap-2"><MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#f4d477]"/>{listing.display_address || listing.addressText || 'Downtown Lindsay'}, Lindsay, CA</p>
    </div>
    {!compact && <p className="relative mt-3 border-t border-[#f4d477]/30 pt-3 text-xs text-[#ffebc6]/80">Community-shared from Lindsay Parks and Recreation's event flyer. Check with the organizer for updates.</p>}
  </section>;
}
