import { useState, useEffect } from 'react';
import { rankingsAPI } from '../api';

// The student's standing in each of their target exams, for the small rank widgets on Home
// and Analysis. These are extras: a failure just means no widget, never an error state.
// Every number is a rank among ParikshaPro students only.
export default function useRankSummary() {
  const [rows, setRows] = useState(null); // null = not loaded (or failed)
  useEffect(() => {
    let live = true;
    rankingsAPI.summary().then(r => { if (live) setRows(r.data.summary || []); }).catch(() => {});
    return () => { live = false; };
  }, []);
  return rows;
}
