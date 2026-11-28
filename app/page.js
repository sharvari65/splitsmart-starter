'use client';

import { useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabaseClient';

const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN');

export default function Home() {
  const [session, setSession] = useState(null);
  const [checking, setChecking] = useState(true);
  const [groups, setGroups] = useState([]);
  const [groupId, setGroupId] = useState('');
  const [expenses, setExpenses] = useState([]);
  const [loadingExpenses, setLoadingExpenses] = useState(false);
  const [expensesError, setExpensesError] = useState('');
  const [text, setText] = useState('');
  const [addingExpense, setAddingExpense] = useState(false);
  const addingExpenseRef = useRef(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authMsg, setAuthMsg] = useState('');
  const [groupsError, setGroupsError] = useState('');
  const [actionError, setActionError] = useState('');

  useEffect(() => {
    let isCurrent = true;
    const initializeSession = async () => {
      try {
        const { data, error } = await supabase.auth.getSession();
        if (error) {
          if (isCurrent) setAuthMsg('We couldn’t check your sign-in. Please try signing in again.');
          return;
        }
        if (isCurrent) setSession(data.session);
      } catch {
        if (isCurrent) setAuthMsg('We couldn’t check your sign-in. Please try signing in again.');
      } finally {
        if (isCurrent) setChecking(false);
      }
    };
    initializeSession();
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => {
      isCurrent = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  const loadGroups = async () => {
    setGroupsError('');
    try {
      const { data, error } = await supabase.from('groups').select('*').order('created_at');
      if (error) {
        setGroupsError('We couldn’t load your groups. Please try again.');
        return;
      }
      setGroups(data || []);
      if (data && data.length) setGroupId((cur) => (data.find((g) => g.id === cur) ? cur : data[0].id));
    } catch {
      setGroupsError('We couldn’t load your groups. Please try again.');
    }
  };
  useEffect(() => {
    if (session) {
      loadGroups();
    } else {
      setGroups([]);
      setGroupId('');
      setGroupsError('');
      setActionError('');
    }
  }, [session]);

  useEffect(() => {
    if (!session || !groupId) {
      setExpenses([]);
      setExpensesError('');
      setLoadingExpenses(false);
      return;
    }

    let isCurrent = true;
    const loadExpenses = async () => {
      setLoadingExpenses(true);
      setExpensesError('');
      try {
        const { data, error } = await supabase.from('expenses').select('*').eq('group_id', groupId).order('created_at');
        if (error) {
          if (isCurrent) setExpensesError('We couldn’t load your expenses. Please try again.');
          return;
        }
        if (isCurrent) setExpenses(data || []);
      } catch {
        if (isCurrent) setExpensesError('We couldn’t load your expenses. Please try again.');
      } finally {
        if (isCurrent) setLoadingExpenses(false);
      }
    };

    loadExpenses();
    return () => { isCurrent = false; };
  }, [session, groupId]);

  const signUp = async () => {
    setAuthMsg('');
    try {
      const { error } = await supabase.auth.signUp({ email, password });
      setAuthMsg(error ? error.message : 'Account created — you are signed in!');
    } catch {
      setAuthMsg('We couldn’t create your account. Please try again.');
    }
  };
  const signIn = async () => {
    setAuthMsg('');
    try {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) setAuthMsg(error.message);
    } catch {
      setAuthMsg('We couldn’t sign you in. Please try again.');
    }
  };
  const signOut = async () => {
    setActionError('');
    try {
      const { error } = await supabase.auth.signOut();
      if (error) setActionError('We couldn’t sign you out. Please try again.');
    } catch {
      setActionError('We couldn’t sign you out. Please try again.');
    }
  };

  const createGroup = async () => {
    const name = prompt('Name your group (e.g. Goa Trip):');
    if (!name) return;
    setActionError('');
    try {
      const { data: g, error } = await supabase.from('groups').insert({ name, created_by: session.user.id }).select().single();
      if (error) {
        setActionError('We couldn’t create that group. Please try again.');
        return;
      }
      const { error: memberError } = await supabase.from('group_members').insert({ group_id: g.id, user_id: session.user.id });
      if (memberError) {
        setActionError('The group was created, but we couldn’t add you to it. Please try again.');
        return;
      }
      await loadGroups();
      setGroupId(g.id);
    } catch {
      setActionError('We couldn’t create that group. Please try again.');
    }
  };

  const joinGroup = async () => {
    const code = prompt('Enter the group code:');
    if (!code) return;
    setActionError('');
    try {
      const { data, error } = await supabase.rpc('join_group', { code });
      if (error) {
        setActionError('We couldn’t join that group. Check the code and try again.');
        return;
      }
      await loadGroups();
      setGroupId(data);
    } catch {
      setActionError('We couldn’t join that group. Please try again.');
    }
  };

  const total = expenses.reduce((sum, e) => sum + Number(e.amount || 0), 0);
  const currentGroup = groups.find((g) => g.id === groupId);

  const addExpense = async () => {
    const t = text.trim();
    if (!t || !groupId || addingExpenseRef.current) return;
    addingExpenseRef.current = true;
    setAddingExpense(true);
    setActionError('');
    try {
      const res = await fetch('/api/split', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sentence: t }) });
      const data = await res.json();
      if (!res.ok || data.error) {
        setActionError('We couldn’t work out that split. Try rephrasing the expense.');
        return;
      }
      const { data: rows, error } = await supabase.from('expenses')
        .insert({ user_id: session.user.id, group_id: groupId, name: data.description || t, paid_by: data.paidBy || 'You', amount: data.amount || 0 })
        .select();
      if (error) {
        setActionError('We couldn’t save that expense. Please try again.');
        return;
      }
      setExpenses((list) => [...list, rows[0]]);
      setText('');
    } catch {
      setActionError('We couldn’t add that expense. Please try again.');
    }
    finally {
      addingExpenseRef.current = false;
      setAddingExpense(false);
    }
  };

  const removeExpense = async (id) => {
    setActionError('');
    try {
      const { error } = await supabase.from('expenses').delete().eq('id', id);
      if (error) {
        setActionError('We couldn’t remove that expense. Please try again.');
        return;
      }
      setExpenses((list) => list.filter((e) => e.id !== id));
    } catch {
      setActionError('We couldn’t remove that expense. Please try again.');
    }
  };

  if (checking) return <main className="app-page"><div className="app-card">Loading…</div></main>;

  if (!session) {
    return (
      <main className="app-page">
        <div className="app-card">
          <div style={styles.header}><div style={styles.brand}><div style={styles.logo}>S</div><div style={styles.title}>SplitSmart</div></div></div>
          <p style={{ color: '#6b7280', fontSize: 14, marginBottom: 16 }}>Sign in to see your groups on any device.</p>
          <input style={styles.input2} type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" />
          <input style={styles.input2} type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password (6+ characters)" />
          <div style={{ display: 'flex', gap: 10, marginTop: 6 }}>
            <button style={styles.authBtn} onClick={signUp}>Sign up</button>
            <button style={styles.authBtnAlt} onClick={signIn}>Sign in</button>
          </div>
          {authMsg && <div style={{ marginTop: 12, fontSize: 13, color: '#1C5FD4' }}>{authMsg}</div>}
        </div>
      </main>
    );
  }

  return (
    <main className="app-page">
      <div className="app-card">
        <div style={styles.header}>
          <div style={styles.brand}><div style={styles.logo}>S</div><div style={styles.title}>SplitSmart</div></div>
          <button style={styles.signout} onClick={signOut}>Sign out</button>
        </div>
        {actionError && <div style={styles.actionError} role="alert">{actionError}</div>}

        <div className="app-group-bar" style={styles.groupBar}>
          <select className="app-group-select" style={styles.select} value={groupId} onChange={(e) => setGroupId(e.target.value)}>
          {groups.length === 0 && <option value="">{groupsError ? 'Groups unavailable' : 'No groups yet'}</option>}
            {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
          <button className="app-group-action" style={styles.gbtn} onClick={createGroup}>+ New</button>
          <button className="app-group-action" style={styles.gbtn} onClick={joinGroup}>Join</button>
        </div>
        {groupsError && (
        <div style={styles.groupsError} role="alert">
          <span>{groupsError}</span>
          <button style={styles.retry} onClick={loadGroups}>Retry</button>
        </div>
        )}
        {currentGroup && <div className="app-invite-code" style={styles.codeLine}>Invite code: <b>{currentGroup.join_code}</b></div>}

        {groupId ? (
          <>
            <div className="app-add-row" style={styles.addRow}>
              <input style={styles.input} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addExpense()} placeholder="Add an expense…" />
              <button
                style={styles.addBtn}
                onClick={addExpense}
                disabled={addingExpense}
                aria-label={addingExpense ? 'Adding expense' : 'Add expense'}
                aria-busy={addingExpense}
              >
                {addingExpense ? <span className="app-spinner app-spinner-on-primary" aria-hidden="true" /> : '+'}
              </button>
            </div>
            <div style={styles.list} aria-busy={loadingExpenses}>
              {loadingExpenses ? (
                <div style={styles.loading} role="status">
                  <span className="app-spinner" aria-hidden="true" />
                  <span>Loading expenses…</span>
                </div>
              ) : expensesError ? (
                <div style={styles.expenseError} role="alert">{expensesError}</div>
              ) : expenses.length === 0 ? (
                <div style={styles.emptyExpense} role="status">
                  <strong>No expenses yet</strong>
                  <span>Add your first expense above to get started.</span>
                </div>
              ) : expenses.map((e) => (
                <div key={e.id} className="app-expense-item" style={styles.item}>
                  <div style={styles.itemEmoji}>{e.emoji || '🧾'}</div>
                  <div style={styles.itemMain}>
                    <div className="app-expense-name" style={styles.itemName}>{e.name}</div>
                    <div className="app-expense-paid" style={styles.itemPaid}>paid by {e.paid_by}</div>
                  </div>
                  <div className="app-expense-amount" style={styles.itemAmount}>{inr(e.amount)}</div>
                  <button style={styles.remove} onClick={() => removeExpense(e.id)}>×</button>
                </div>
              ))}
            </div>
            {!loadingExpenses && !expensesError && <div style={styles.total}>Total {inr(total)}</div>}
          </>
        ) : (
          <div style={styles.empty}>Create a group or join one with a code to get started.</div>
        )}
      </div>
    </main>
  );
}

const styles = {
  header: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 },
  brand: { display: 'flex', alignItems: 'center', gap: 10 },
  logo: { width: 36, height: 36, borderRadius: 11, display: 'grid', placeItems: 'center', color: '#fff', fontWeight: 800, fontSize: 18, background: 'linear-gradient(135deg, var(--blue), var(--cyan))' },
  title: { fontSize: 20, fontWeight: 800 },
  signout: { border: '1px solid var(--line)', background: '#fff', borderRadius: 10, padding: '7px 13px', fontSize: 13, fontWeight: 700, color: 'var(--muted)', cursor: 'pointer' },
  groupBar: { display: 'flex', gap: 8, marginBottom: 8 },
  select: { border: '1px solid var(--line)', borderRadius: 12, padding: '10px 12px', fontSize: 14, fontWeight: 700, background: '#f7f9fc', color: 'var(--ink)' },
  gbtn: { border: '1px solid var(--line)', background: '#fff', borderRadius: 12, padding: '0 14px', fontSize: 13.5, fontWeight: 800, color: 'var(--blue)', cursor: 'pointer' },
  codeLine: { fontSize: 12.5, color: 'var(--muted)', marginBottom: 14 },
  addRow: { display: 'flex', gap: 10, marginBottom: 16 },
  input: { flex: 1, minWidth: 0, border: '1px solid var(--line)', borderRadius: 14, padding: '13px 15px', fontSize: 15, outline: 'none', background: '#f7f9fc' },
  input2: { width: '100%', border: '1px solid var(--line)', borderRadius: 12, padding: '12px 14px', fontSize: 15, outline: 'none', background: '#f7f9fc', marginBottom: 10, boxSizing: 'border-box' },
  authBtn: { flex: 1, border: 'none', borderRadius: 12, padding: '12px', color: '#fff', fontSize: 15, fontWeight: 800, background: 'linear-gradient(135deg, var(--blue), var(--cyan))', cursor: 'pointer' },
  authBtnAlt: { flex: 1, border: '1px solid var(--line)', borderRadius: 12, padding: '12px', color: 'var(--ink)', fontSize: 15, fontWeight: 800, background: '#fff', cursor: 'pointer' },
  addBtn: { flex: 'none', width: 48, display: 'grid', placeItems: 'center', borderRadius: 14, border: 'none', color: '#fff', fontSize: 24, fontWeight: 700, background: 'linear-gradient(135deg, var(--blue), var(--cyan))', cursor: 'pointer' },
  list: { display: 'flex', flexDirection: 'column', gap: 10, minHeight: 60 },
  loading: { display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, color: 'var(--muted)', fontSize: 14, padding: '24px 12px' },
  expenseError: { color: '#b42318', fontSize: 14, textAlign: 'center', padding: '24px 12px' },
  actionError: { color: '#b42318', background: '#fff5f4', border: '1px solid #fecdca', borderRadius: 12, fontSize: 14, padding: '10px 12px', marginBottom: 14 },
  groupsError: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, color: '#b42318', background: '#fff5f4', border: '1px solid #fecdca', borderRadius: 12, fontSize: 14, padding: '8px 12px', marginBottom: 14 },
  retry: { flex: 'none', border: 'none', borderRadius: 8, padding: '0 10px', color: 'var(--blue)', background: '#fff', fontWeight: 700, cursor: 'pointer' },
  empty: { color: 'var(--muted)', fontSize: 14, textAlign: 'center', padding: '24px 0' },
  emptyExpense: { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, color: 'var(--muted)', fontSize: 14, textAlign: 'center', padding: '24px 12px', border: '1px dashed var(--line)', borderRadius: 16, background: '#f7f9fc' },
  item: { display: 'flex', alignItems: 'center', gap: 12, background: '#f7f9fc', border: '1px solid var(--line)', borderRadius: 16, padding: '12px 14px' },
  itemEmoji: { width: 38, height: 38, borderRadius: 11, display: 'grid', placeItems: 'center', background: '#fff', border: '1px solid var(--line)', fontSize: 19, flex: 'none' },
  itemMain: { flex: 1, minWidth: 0 },
  itemName: { fontWeight: 700, fontSize: 15, overflowWrap: 'anywhere' },
  itemPaid: { color: 'var(--muted)', fontSize: 12.5, marginTop: 1 },
  itemAmount: { fontWeight: 800, fontSize: 15.5, overflowWrap: 'anywhere' },
  remove: { flex: 'none', width: 44, height: 44, borderRadius: 8, border: 'none', background: 'transparent', color: 'var(--muted)', fontSize: 24, cursor: 'pointer' },
  total: { textAlign: 'center', marginTop: 20, paddingTop: 16, borderTop: '1px solid var(--line)', fontWeight: 800, fontSize: 16 },
};