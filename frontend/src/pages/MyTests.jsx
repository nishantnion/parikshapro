import { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronRight, Plus, WifiOff, CircleAlert, RefreshCw, ClipboardList, LoaderCircle } from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuth } from '../hooks/useAuth';
import { examAPI } from '../api';
import { examLabel, difficultyText } from './shared';
import { useCatalogue } from '../lib/catalogue';
import { shownPct } from '../lib/resultScore';
import '../styles/screens-home.css';

// Tests (design-system-v2 section 11).
//
// The mockup filters by subject (Physics / Chemistry / Maths). A paper here is a
// whole exam with several sections and an attempt stores only its exam
// (exam_category_id), so there is no subject to filter on. The pills filter by
// exam instead, server-side through the endpoint's exam_id parameter.

const PAGE_SIZE = 20;

const dayLabel = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  const startOf = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((startOf(new Date()) - startOf(d)) / 86400000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: diff > 300 ? 'numeric' : undefined });
};

const useOnline = () => {
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener('online', on); window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  return online;
};

function ListSkeleton() {
  return (
    <ul className="tt-list" role="status" aria-label="Loading your tests">
      {[0, 1, 2, 3, 4].map(i => (
        <li key={i} className="tt-row" style={{ cursor: 'default' }} aria-hidden="true">
          <span className="ui-sk" style={{ width: 36, height: 36, borderRadius: 999, flex: 'none' }} />
          <span className="tt-row-main">
            <span className="ui-sk" style={{ width: '65%', height: 16, marginBottom: 8 }} />
            <span className="ui-sk" style={{ width: '40%', height: 12 }} />
          </span>
        </li>
      ))}
    </ul>
  );
}

export default function MyTests() {
  const navigate = useNavigate();
  useCatalogue();
  const { user } = useAuth();
  const online = useOnline();
  const [filter, setFilter] = useState('all');
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [status, setStatus] = useState('loading'); // loading | ok | error
  const [loadingMore, setLoadingMore] = useState(false);
  // Exams worth a pill: the student's targets plus any exam seen in their history.
  const [seen, setSeen] = useState([]);
  const reqId = useRef(0);

  const fetchPage = useCallback((examId, page, append) => {
    const id = ++reqId.current;
    const params = { page, limit: PAGE_SIZE };
    if (examId !== 'all') params.exam_id = examId;
    return examAPI.attempts(params)
      .then(r => {
        if (id !== reqId.current) return; // a newer request owns the screen
        const rows = Array.isArray(r.data?.attempts) ? r.data.attempts : [];
        setItems(prev => (append ? [...prev, ...rows] : rows));
        setTotal(r.data?.total ?? rows.length);
        setSeen(prev => [...new Set([...prev, ...rows.map(a => a.exam_category_id).filter(Boolean)])]);
        setStatus('ok');
      })
      .catch(() => {
        if (id !== reqId.current) return;
        if (append) toast.error('Could not load more tests.', { id: 'tests-more' });
        else setStatus('error');
      })
      .finally(() => { if (id === reqId.current) setLoadingMore(false); });
  }, []);

  // The loading flags are set by the handlers that trigger a fetch, not here.
  useEffect(() => { fetchPage(filter, 1, false); }, [filter, fetchPage]);

  const pick = (id) => { if (id === filter) return; setStatus('loading'); setFilter(id); };
  const retry = () => { setStatus('loading'); fetchPage(filter, 1, false); };
  const more = () => { setLoadingMore(true); fetchPage(filter, page + 1, true); };

  const wasOnline = useRef(online);
  useEffect(() => {
    if (online && !wasOnline.current && status === 'error') fetchPage(filter, 1, false);
    wasOnline.current = online;
  }, [online, status, filter, fetchPage]);

  const targets = Array.isArray(user?.target_exams) ? user.target_exams : [];
  const pills = [...new Set([...targets, ...seen])];
  const page = Math.ceil(items.length / PAGE_SIZE);
  const hasMore = items.length < total;

  return (
    <div className="ui-screen">
      <div className="ui-wrap ui-wide">
        <header className="tt-head">
          <h1 className="tt-title">Tests</h1>
          {/* One create button at a time: the empty state below has its own, so this one waits until there is a test. */}
          {!(status === 'ok' && items.length === 0 && filter === 'all') && (
            <button type="button" className="tt-create" onClick={() => navigate('/schedule')}>
              <Plus size={18} strokeWidth={2.4} aria-hidden="true" /> Create Test
            </button>
          )}
        </header>

        {pills.length > 1 && (
          <div className="tt-filters" role="group" aria-label="Filter by exam">
            {['all', ...pills].map(id => (
              <button key={id} type="button" className="tt-pill" aria-pressed={filter === id} onClick={() => pick(id)}>
                {id === 'all' ? 'All' : examLabel(id)}
              </button>
            ))}
          </div>
        )}

        <div className="tt-label">Recent</div>

        {status === 'loading' && <ListSkeleton />}

        {status === 'error' && (
          <div className="ui-card">
            <div className="ui-state" role="alert">
              <div className="ui-state-icon warn">{online ? <CircleAlert size={24} strokeWidth={1.8} /> : <WifiOff size={24} strokeWidth={1.8} />}</div>
              <div className="ui-state-title">{online ? "Couldn't load your tests" : "You're offline"}</div>
              <div className="ui-state-sub">{online ? 'Something went wrong on our side. Please try again.' : 'Connect to the internet to see your tests.'}</div>
              <button type="button" className="ui-btn" onClick={retry}><RefreshCw size={18} /> Retry</button>
            </div>
          </div>
        )}

        {status === 'ok' && items.length === 0 && (
          <div className="ui-card">
            <div className="ui-state">
              <div className="ui-state-icon"><ClipboardList size={24} strokeWidth={1.8} /></div>
              <div className="ui-state-title">{filter === 'all' ? 'No tests yet' : `No ${examLabel(filter)} tests yet`}</div>
              <div className="ui-state-sub">
                {filter === 'all' ? 'Your first paper takes about 30 seconds to generate.' : 'Tests you finish for this exam will appear here.'}
              </div>
              {filter === 'all'
                ? <button type="button" className="ui-btn" onClick={() => navigate('/schedule')}>Create your first test</button>
                : <button type="button" className="ui-btn-outline" onClick={() => pick('all')}>Show all tests</button>}
            </div>
          </div>
        )}

        {status === 'ok' && items.length > 0 && (
          <>
            <ul className="tt-list">
              {items.map(a => (
                <li key={a.id}>
                  <button type="button" className="tt-row" onClick={() => navigate(`/results/${a.id}`)}>
                    <span className="tt-badge" aria-hidden="true">{examLabel(a.exam_category_id).charAt(0)}</span>
                    <span className="tt-row-main">
                      <span className="tt-row-title">
                        {[dayLabel(a.submitted_at), examLabel(a.exam_category_id), difficultyText(a)].filter(Boolean).join(' · ')}
                      </span>
                      <span className="tt-row-sub">
                        {a.total_questions} question{a.total_questions === 1 ? '' : 's'} · {shownPct(a)}% score
                      </span>
                    </span>
                    <ChevronRight size={20} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
            {hasMore && (
              <button type="button" className="ui-btn-outline tt-more" style={{ width: '100%' }} disabled={loadingMore}
                onClick={more}>
                {loadingMore ? <><LoaderCircle size={18} className="ui-spin" aria-hidden="true" /> Loading</> : 'Load more'}
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
