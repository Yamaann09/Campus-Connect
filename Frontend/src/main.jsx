import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Activity, ArrowDownRight, ArrowUpRight, CalendarDays, Check, ChevronDown, CircleHelp, Compass, ExternalLink, Heart, LayoutDashboard, MapPin, Menu, Plus, Search, ShieldAlert, Sparkles, Ticket, Users, X } from 'lucide-react';
import './styles.css';

const API = 'https://campus-connect-98ux.onrender.com/api';
async function request(path, options = {}) {
  const response = await fetch(`${API}${path}`, { ...options, headers: { 'Content-Type': 'application/json', ...options.headers } });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(body.error || `Request failed (${response.status})`);
    error.status = response.status;
    throw error;
  }
  return body;
}

function normalizeEvents(payload) {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.events)) return payload.events;
  if (Array.isArray(payload?.data)) return payload.data;
  return [];
}
const safeTitle = (event) => event.title || 'Untitled campus event';
const shortId = (id = '') => id.length > 14 ? `${id.slice(0, 8)}…${id.slice(-4)}` : id;
const themes = [
  { cls: 'lavender', icon: '✳', kind: 'Ideas & innovation' }, { cls: 'peach', icon: '◒', kind: 'Community' },
  { cls: 'mint', icon: '⌘', kind: 'Technology' }, { cls: 'blue', icon: '✦', kind: 'Learning' }
];

function App() {
  const [role, setRole] = useState('student');
  const [organizerChoice, setOrganizerChoice] = useState('');
  const [events, setEvents] = useState([]);
  const registrations = [];
  const [savedEvents, setSavedEvents] = useState(() => {
    try {
      const stored = JSON.parse(localStorage.getItem('campuspulse:saved-events') || '[]');
      return Array.isArray(stored) ? stored.filter((id) => typeof id === 'string') : [];
    }
    catch { return []; }
  });
  const [attendees, setAttendees] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [selected, setSelected] = useState(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('All events');
  const [sort, setSort] = useState('featured');
  const [view, setView] = useState('events');
  const [mobileMenu, setMobileMenu] = useState(false);
  const searchRef = useRef(null);
  const organizerIds = useMemo(() => [...new Set(events.map((event) => event.organizer_id).filter(Boolean))], [events]);
  const activeOrganizerId = organizerIds.includes(organizerChoice) ? organizerChoice : organizerIds[0] || '';

  const loadEvents = useCallback(async () => {
    setLoading(true); setError('');
    try { setEvents(normalizeEvents(await request('/events'))); }
    catch (e) { setError(e.message); setEvents([]); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { loadEvents(); }, [loadEvents]);
  useEffect(() => { setView('events'); setNotice(''); }, [role]);
  useEffect(() => {
    try { localStorage.setItem('campuspulse:saved-events', JSON.stringify(savedEvents)); }
    catch { /* Saved events remain usable for the current session if storage is unavailable. */ }
  }, [savedEvents]);
  useEffect(() => {
    const onShortcut = (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault(); searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onShortcut);
    return () => window.removeEventListener('keydown', onShortcut);
  }, []);
  const filteredEvents = useMemo(() => {
    const matches = events.filter((event) => {
    const searchText = `${safeTitle(event)} ${event.status || ''} ${event.organizer_id || ''}`.toLowerCase();
    const matchesQuery = searchText.includes(query.toLowerCase());
    const matchesState = filter === 'Saved' ? savedEvents.includes(event.id) : filter === 'All events' || (filter === 'Open' ? event.status === 'open' : event.status !== 'open');
    const matchesHosted = view !== 'hosted' || event.organizer_id === activeOrganizerId;
    return matchesQuery && matchesState && matchesHosted;
    });
    if (sort === 'title') matches.sort((a, b) => safeTitle(a).localeCompare(safeTitle(b)));
    if (sort === 'capacity') matches.sort((a, b) => (b.capacity ?? -1) - (a.capacity ?? -1));
    return matches;
  }, [events, filter, activeOrganizerId, query, savedEvents, sort, view]);

  const toggleSaved = (eventId) => setSavedEvents((current) => current.includes(eventId) ? current.filter((id) => id !== eventId) : [...current, eventId]);

  const showEvent = async (event) => {
    setSelected({ ...event, loadingDetail: true });
    try { setSelected(await request(`/events/${encodeURIComponent(event.id)}`)); }
    catch (e) { setSelected({ ...event, detailError: e.message }); }
  };
  const register = () => setNotice('Sign-in is required to register, and sign-in is not available in this frontend yet.');
  const loadAttendees = async (event) => {
    setNotice(''); setAttendees([]); setSelected({ ...event, attendeeLoading: true });
    try {
      const result = await request(`/events/${encodeURIComponent(event.id)}/registrations`);
      setAttendees(Array.isArray(result) ? result : (result.registrations || result.data || []));
      setSelected({ ...event, showAttendees: true });
    } catch (e) {
      setSelected({ ...event, attendeeError: e.message });
      setNotice(e.status === 401 ? 'Attendee lists need a Bearer token. Authentication is not enabled in this frontend.' : e.message);
    }
  };

  const changeRole = (nextRole) => { setRole(nextRole); };
  const isRegistered = (eventId) => registrations.some((item) => (item.event_id || item.event?.id || item.eventId) === eventId);

  return <div className="app-shell">
    <header className="topbar">
      <a className="brand" href="#home" aria-label="CampusPulse home"><span className="brand-mark">✳</span><span>Campus<span className="brand-light">Pulse</span></span></a>
      <nav className={`main-nav ${mobileMenu ? 'nav-open' : ''}`} aria-label="Main navigation">
        <button className={view === 'events' ? 'nav-item active' : 'nav-item'} onClick={() => { setView('events'); setMobileMenu(false); }}><Compass size={17}/> Discover</button>
        <button className={view === 'hosted' ? 'nav-item active' : 'nav-item'} onClick={() => { setView(view === 'hosted' ? 'events' : 'hosted'); setMobileMenu(false); }}><LayoutDashboard size={17}/> My workspace</button>
      </nav>
      <div className="top-actions">
        <span className="api-status"><span className={`status-dot ${error ? 'offline-dot' : ''}`}/>{error ? 'API unavailable' : loading ? 'Connecting…' : 'API connected'}</span>
        <label className="role-select"><span className="sr-only">Choose screen</span><select value={role} onChange={(e) => changeRole(e.target.value)}><option value="student">Student view</option><option value="organizer">Organizer view</option><option value="admin">Admin view</option></select><ChevronDown size={14}/></label>
        <button className="mobile-toggle" onClick={() => setMobileMenu(!mobileMenu)} aria-label="Toggle navigation">{mobileMenu ? <X/> : <Menu/>}</button>
      </div>
    </header>

    <main className="page-wrap">
      <section className="welcome-row">
        <div><div className="eyebrow"><Sparkles size={14}/> YOUR CAMPUS, IN MOTION</div><h1>{role === 'student' ? 'Find your next thing.' : role === 'organizer' ? 'Make something happen.' : 'A pulse on campus.'}</h1><p>{role === 'student' ? 'The people, ideas, and moments that make campus yours.' : role === 'organizer' ? 'Bring your community together, one event at a time.' : 'See what’s bringing your campus community together.'}</p></div>
        <div className="user-context"><div className="avatar">{role === 'student' ? '◎' : role === 'organizer' ? '✳' : '▦'}</div><div className="profile-copy"><strong>{role === 'student' ? 'Public event browser' : role === 'organizer' ? 'Organizer event view' : 'Campus reports'}</strong><span>{role === 'student' ? 'No sign-in · public event data' : role === 'organizer' ? 'Choose an organizer from live events' : 'Public event data'}</span></div>{role === 'organizer' && <label className="profile-menu"><span className="sr-only">Choose organizer</span><select value={activeOrganizerId} onChange={(e) => setOrganizerChoice(e.target.value)}>{organizerIds.map((id) => <option value={id} key={id}>{shortId(id)}</option>)}</select><ChevronDown size={14}/></label>}</div>
      </section>

      {(notice || error) && <div className={`notice ${error ? 'notice-error' : ''}`} role="status"><ShieldAlert size={17}/><span>{error || notice}</span><button onClick={() => { setNotice(''); setError(''); }} aria-label="Dismiss"><X size={15}/></button></div>}

      {role === 'student' && <section className="student-strip"><div className="streak-card"><span className="streak-icon"><Compass size={18}/></span><div><strong>Explore your campus</strong><span>Browse public events from the live API.</span></div><span className="streak-number">LIVE</span></div><div className="mini-stat"><span className="mini-stat-icon"><Ticket size={17}/></span><div><strong>—</strong><span>Sign-in required</span></div></div><div className="mini-stat"><span className="mini-stat-icon blue-icon"><CalendarDays size={17}/></span><div><strong>{events.length}</strong><span>Campus events</span></div></div></section>}

      {role === 'organizer' && <section className="organizer-panel"><div className="panel-top"><div><div className="eyebrow">ORGANIZER WORKSPACE</div><h2>Explore events by organizer</h2></div><span className="count-chip">{events.filter(e => e.organizer_id === activeOrganizerId).length} hosted</span></div><div className="create-callout"><div className="create-icon"><Plus size={19}/></div><div><strong>Event tools are view only</strong><p>Sign-in and event creation aren’t available here yet. Use the organizer selector to explore public events and protected attendee lists.</p></div><span className="api-only-tag">PUBLIC DATA</span></div></section>}

      {role === 'admin' && <section className="admin-summary"><div className="panel-top"><div><div className="eyebrow">CAMPUS OVERVIEW</div><h2>Campus event reports</h2></div><span className="count-chip">Live event data</span></div><div className="summary-grid"><div className="summary-card"><span>Total events</span><strong>{events.length}</strong><small><Activity size={14}/> From the live API</small></div><div className="summary-card"><span>Open for registration</span><strong>{events.filter(e => e.status === 'open').length}</strong><small><ArrowUpRight size={14}/> Events marked open</small></div><div className="summary-card"><span>Closed events</span><strong>{events.filter(e => e.status !== 'open').length}</strong><small><ArrowDownRight size={14}/> Not open for registration</small></div></div></section>}

      <section className="events-section">
        <div className="section-heading"><div><div className="eyebrow">{role === 'student' ? 'MADE FOR YOUR CAMPUS' : role === 'organizer' ? 'EVENT DIRECTORY' : 'CAMPUS-WIDE'}</div><h2>{view === 'hosted' ? 'Events by selected organizer' : role === 'student' ? 'Upcoming campus events' : 'All campus events'} <span className="heading-count">{filteredEvents.length}</span></h2></div><button className="filter-button" onClick={loadEvents} disabled={loading}><Activity size={15}/> {loading ? 'Refreshing…' : 'Refresh'}</button></div>
        <div className="toolbar"><div className="search-box"><Search size={17}/><input ref={searchRef} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search title, status, or organizer…" aria-label="Search events"/><kbd>⌘ K</kbd></div><div className="toolbar-options"><div className="filter-tabs">{['All events', 'Open', 'Closed', 'Saved'].map((option) => <button key={option} className={filter === option ? 'filter-tab selected' : 'filter-tab'} onClick={() => setFilter(option)}>{option}{option === 'Saved' && <span className="tab-count">{savedEvents.length}</span>}</button>)}</div><label className="sort-control"><span>Sort</span><select aria-label="Sort events" value={sort} onChange={(e) => setSort(e.target.value)}><option value="featured">Featured</option><option value="title">Title A–Z</option><option value="capacity">Capacity</option></select><ChevronDown size={13}/></label></div></div>
        {loading ? <div className="event-grid">{[1,2,3,4,5,6].map((n) => <div className="event-skeleton" key={n}><div/><span/><span/></div>)}</div> : filteredEvents.length ? <div className="event-grid">{filteredEvents.map((event, index) => <EventCard key={event.id} event={event} index={index} role={role} registered={isRegistered(event.id)} saved={savedEvents.includes(event.id)} onSave={() => toggleSaved(event.id)} onOpen={() => showEvent(event)} onAttendees={() => loadAttendees(event)}/>)}</div> : <div className="empty-state"><span className="empty-icon"><Search/></span><h3>{error ? 'We couldn’t load events' : filter === 'Saved' ? 'No saved events yet' : 'No events match that search'}</h3><p>{error ? 'Check your connection to the campus events API, then try again.' : filter === 'Saved' ? 'Tap the heart on any event to keep it close.' : 'Try another search or switch the filter.'}</p><button className="button secondary" onClick={filter === 'Saved' ? () => setFilter('All events') : loadEvents}>{filter === 'Saved' ? 'Explore events' : 'Try again'}</button></div>}
        <div className="data-note"><span className="status-dot"/> Showing live data from Campus Connect <span>·</span> {events.length} events</div>
      </section>

      {role === 'admin' && <section className="reports-table"><div className="section-heading"><div><div className="eyebrow">EVENT PERFORMANCE & AUDIT</div><h2>Event status report</h2></div></div><div className="table-wrap"><table><thead><tr><th>Event</th><th>Organizer ID</th><th>Capacity</th><th>Status</th></tr></thead><tbody>{events.slice(0, 8).map(e => <tr key={e.id}><td>{safeTitle(e)}</td><td className="mono">{shortId(e.organizer_id)}</td><td>{e.capacity ?? '—'}</td><td><span className={`status-pill ${e.status === 'open' ? 'open' : ''}`}>{e.status || 'unknown'}</span></td></tr>)}</tbody></table></div><p className="report-note"><CircleHelp size={14}/> Registration and check-in analytics require sign-in, which isn’t available in this frontend yet.</p></section>}
    </main>
    <footer><a className="brand footer-brand" href="#home"><span className="brand-mark">✳</span><span>Campus<span className="brand-light">Pulse</span></span></a><span>Made for the moments between classes.</span><span className="footer-live"><span className={`status-dot ${error ? 'offline-dot' : ''}`}/>{error ? 'Campus Connect is unavailable' : 'Connected to Campus Connect'}</span></footer>

    {selected && <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) setSelected(null); }}><section className="event-modal" role="dialog" aria-modal="true" aria-labelledby="modal-title"><button className="modal-close" onClick={() => setSelected(null)} aria-label="Close"><X/></button><div className={`modal-art ${themes[Math.abs(events.findIndex(e => e.id === selected.id)) % themes.length]?.cls || 'lavender'}`}><span>✳</span><small>CAMPUSPULSE EVENT</small></div><div className="modal-content"><div className="eyebrow">EVENT DETAILS</div><h2 id="modal-title">{safeTitle(selected)}</h2>{selected.loadingDetail && <p className="detail-loading">Loading the latest event details…</p>}<div className="detail-list"><div><Users size={17}/><span>Hosted by <b className="mono">{shortId(selected.organizer_id)}</b></span></div><div><Ticket size={17}/><span>Capacity <b>{selected.capacity ?? 'Not specified'}</b></span></div><div><Activity size={17}/><span>Status <b className={`status-pill ${selected.status === 'open' ? 'open' : ''}`}>{selected.status || 'unknown'}</b></span></div></div>{selected.detailError && <p className="detail-error">Couldn’t refresh event details: {selected.detailError}</p>}{selected.showAttendees && <div className="attendee-list"><strong>Attendees</strong>{attendees.length ? attendees.map((a, i) => <div key={a.id || i}>{a.name || a.email || a.user_id || 'Registered attendee'}</div>) : <p>No registration records returned.</p>}</div>}{selected.attendeeError && <p className="detail-error">Attendee list unavailable: {selected.attendeeError}</p>}<div className="modal-actions">{role === 'student' ? <button className="button primary" onClick={() => register(selected)} disabled={isRegistered(selected.id) || selected.status !== 'open'}><Ticket size={16}/>{isRegistered(selected.id) ? 'Registered' : selected.status !== 'open' ? 'Registration closed' : 'Sign-in required to register'}</button> : <button className="button secondary" onClick={() => loadAttendees(selected)}><Users size={16}/> View attendees</button>}<span className="mono event-id">ID {shortId(selected.id)}</span></div></div></section></div>}
  </div>;
}

function EventCard({ event, index, role, registered, saved, onSave, onOpen, onAttendees }) {
  const theme = themes[index % themes.length];
  const open = event.status === 'open';
  return <article className="event-card"><div className={`event-art ${theme.cls}`}><button className="art-open" onClick={onOpen} aria-label={`View ${safeTitle(event)}`}><span className="art-symbol">{theme.icon}</span><span className="art-label">{theme.kind}</span><span className="art-orbit orbit-one"/><span className="art-orbit orbit-two"/></button><button className={`save-button ${saved ? 'saved' : ''}`} onClick={onSave} aria-label={saved ? 'Remove saved event' : 'Save event'} title={saved ? 'Remove saved event' : 'Save event'}><Heart size={17} fill={saved ? 'currentColor' : 'none'}/></button></div><div className="event-card-body"><div className="event-meta"><span className={`status-pill ${open ? 'open' : ''}`}><span className="status-dot"/>{open ? 'Open' : (event.status || 'Closed')}</span><span className="capacity-label"><Users size={13}/> {event.capacity ?? '—'} spots</span></div><button className="event-title" onClick={onOpen}>{safeTitle(event)}</button><div className="event-subline"><span><MapPin size={14}/> Campus event</span><span><CalendarDays size={14}/> Details</span></div><div className="event-card-bottom"><span className="organizer-caption">BY <span className="mono">{shortId(event.organizer_id)}</span></span><div className="card-actions">{role === 'student' && <button className={registered ? 'button small registered' : 'button small primary'} disabled={!open || registered} onClick={onOpen}>{registered ? <><Check size={14}/> Going</> : 'Details'}</button>}{role !== 'student' && <button className="icon-button" onClick={onAttendees} title="View attendees"><Users size={16}/></button>}<button className="arrow-button" onClick={onOpen} aria-label="Event details"><ExternalLink size={15}/></button></div></div></div></article>;
}

createRoot(document.getElementById('root')).render(<React.StrictMode><App/></React.StrictMode>);
