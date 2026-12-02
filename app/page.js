'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '../lib/supabaseClient';

const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN');
const expenseCategories = [
  'Travel',
  'Food',
  'Entertainment',
  'Stationery',
  'Other',
];
const inferExpenseCategory = (value) => (
  /\b(bus|buses|cab|taxi|train|metro|flight|airfare|uber|ola|rickshaw|auto|fuel|petrol|toll|parking|fare)\b/i.test(String(value || ''))
    ? 'Travel'
    : ''
);
const getExpenseCategory = (expense) => {
  const category = expenseCategories.find((option) => (
    option.toLocaleLowerCase() === String(expense.category || '').trim().toLocaleLowerCase()
  ));
  if (category && category !== 'Other') return category;
  return inferExpenseCategory(expense.name) || category || 'Other';
};
const getGroupIcon = (name = '') => {
  const normalizedName = name.toLocaleLowerCase();
  if (/\b(trip|travel|vacation|holiday)\b/.test(normalizedName)) return { icon: '✈️', kind: 'travel' };
  if (/\b(shopping|shop|groceries)\b/.test(normalizedName)) return { icon: '🛒', kind: 'shopping' };
  if (/\b(farewell|congratulations|congrats|celebration|party)\b/.test(normalizedName)) return { icon: '🎉', kind: 'celebration' };
  if (/\b(office|work|outing)\b/.test(normalizedName)) return { icon: '🏢', kind: 'office' };
  return { icon: '🏠', kind: 'default' };
};
const getEqualShares = (amount, memberIds) => {
  const totalCents = Math.round(amount * 100);
  const baseCents = Math.floor(totalCents / memberIds.length);
  const extraCents = totalCents % memberIds.length;
  return memberIds.map((userId, index) => ({
    userId,
    amount: (baseCents + (index < extraCents ? 1 : 0)) / 100,
  }));
};
const getExpensePayerId = (expense, members, names) => {
  const paidBy = String(expense.paid_by || '').trim().toLocaleLowerCase();
  if (paidBy === 'you') return expense.created_by || expense.user_id || null;
  if (!paidBy) return null;

  const matches = members.filter((member) => {
    const userId = member.userId || member.user_id;
    const fullName = String(names[userId] || member.name || '').trim().toLocaleLowerCase();
    return fullName === paidBy || fullName.split(/\s+/)[0] === paidBy;
  });
  return matches.length === 1 ? matches[0].userId || matches[0].user_id : null;
};
const getCurrentUserGroupBalance = (expenses, members, names, currentUserId) => {
  const balances = new Map();
  let hasSplits = false;

  for (const expense of expenses) {
    const splitMemberIds = Array.isArray(expense.split_member_ids) ? expense.split_member_ids : [];
    if (!splitMemberIds.length) continue;
    const shares = getEqualShares(Number(expense.amount), splitMemberIds);
    const payerId = getExpensePayerId(expense, members, names);
    if (!payerId) continue;

    if (payerId === currentUserId) {
      const otherShares = shares.filter((share) => share.userId !== currentUserId);
      if (!otherShares.length) continue;
      hasSplits = true;
      for (const share of otherShares) {
        balances.set(share.userId, (balances.get(share.userId) || 0) + share.amount);
      }
    } else {
      const currentUserShare = shares.find((share) => share.userId === currentUserId);
      if (!currentUserShare) continue;
      hasSplits = true;
      balances.set(payerId, (balances.get(payerId) || 0) - currentUserShare.amount);
    }
  }

  const counterpartBalances = [...balances.entries()]
    .map(([userId, amount]) => ({ userId, amount: Math.round(amount * 100) / 100 }))
    .filter((balance) => balance.amount !== 0);
  return {
    amount: Math.round(counterpartBalances.reduce((sum, balance) => sum + balance.amount, 0) * 100) / 100,
    hasSplits,
    counterpartBalances,
  };
};
const parseExpenseAmount = (value) => {
  const amountText = value.trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(amountText)) return null;
  const amount = Number(amountText);
  return Number.isFinite(amount) && amount > 0 ? amount : null;
};
const formatDateTime = (value) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Date unavailable'
    : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
};
const normalizeFullName = (name) => name.trim().replace(/\s+/g, ' ');
const getFullNameError = (name) => (
  /^[\p{L}]+(?: [\p{L}]+)+$/u.test(normalizeFullName(name))
    ? ''
    : 'Enter your first and last name using letters and spaces only.'
);

const normalizeIndianMobile = (value) => {
  let digits = value.replace(/\D/g, '');
  if (digits.length > 10 && digits.startsWith('91')) digits = digits.slice(2);
  return digits.slice(0, 10);
};

export default function Home() {
  return <SplitSmartApp />;
}

export function SplitSmartApp({ initialGroupId = '', initialTab = 'groups' }) {
  const router = useRouter();
  const [session, setSession] = useState(null);
  const [checking, setChecking] = useState(true);
  const [groups, setGroups] = useState([]);
  const [groupId, setGroupId] = useState(initialGroupId);
  const [activeTab, setActiveTab] = useState(initialTab);
  const [groupSearch, setGroupSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [groupSummaries, setGroupSummaries] = useState({});
  const [loadingGroupSummaries, setLoadingGroupSummaries] = useState(false);
  const [groupOverviewError, setGroupOverviewError] = useState('');
  const [isCreateGroupOpen, setIsCreateGroupOpen] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [createGroupError, setCreateGroupError] = useState('');
  const [creatingGroup, setCreatingGroup] = useState(false);
  const [expenses, setExpenses] = useState([]);
  const [profileNames, setProfileNames] = useState({});
  const [loadingExpenses, setLoadingExpenses] = useState(false);
  const [expensesError, setExpensesError] = useState('');
  const [groupMembers, setGroupMembers] = useState([]);
  const [selectedMemberIds, setSelectedMemberIds] = useState([]);
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [membersError, setMembersError] = useState('');
  const [text, setText] = useState('');
  const [expenseCategory, setExpenseCategory] = useState('Other');
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [splitMenuOpen, setSplitMenuOpen] = useState(false);
  const [addingExpense, setAddingExpense] = useState(false);
  const addingExpenseRef = useRef(false);
  const [editingExpenseId, setEditingExpenseId] = useState('');
  const [editTitle, setEditTitle] = useState('');
  const [editAmount, setEditAmount] = useState('');
  const [editCategory, setEditCategory] = useState('');
  const [busyExpenseId, setBusyExpenseId] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authMode, setAuthMode] = useState('signup');
  const chatFeedRef = useRef(null);
  const [fullName, setFullName] = useState('');
  const [fullNameError, setFullNameError] = useState('');
  const [mobileNumber, setMobileNumber] = useState('');
  const [authMsg, setAuthMsg] = useState('');
  const [groupsError, setGroupsError] = useState('');
  const [actionError, setActionError] = useState('');
  const [actionNotice, setActionNotice] = useState('');
  const [groupActionBusy, setGroupActionBusy] = useState('');
  const [pendingInviteCode, setPendingInviteCode] = useState('');
  const joiningInviteRef = useRef('');

  useEffect(() => {
    const inviteCode = new URLSearchParams(window.location.search).get('join')?.trim();
    if (inviteCode) setPendingInviteCode(inviteCode);
  }, []);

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
      if (initialGroupId && !data?.some((group) => group.id === initialGroupId)) {
        setGroupId('');
        setGroupsError('This group is unavailable or you no longer have access to it.');
        return;
      }
      if (data && data.length) {
        setGroupId((cur) => (
          data.find((group) => group.id === cur)
            ? cur
            : initialGroupId || data[0].id
        ));
      } else if (initialGroupId) {
        setGroupId('');
        setGroupsError('This group is unavailable or you no longer have access to it.');
      }
    } catch {
      setGroupsError('We couldn’t load your groups. Please try again.');
    }
  };
  useEffect(() => {
    if (checking) return;
    if (session) {
      loadGroups();
    } else {
      setGroups([]);
      setGroupId('');
      setGroupsError('');
      setActionError('');
    }
  }, [session, checking]);

  useEffect(() => {
    if (!session || !groups.length) {
      setGroupSummaries({});
      setGroupOverviewError('');
      setLoadingGroupSummaries(false);
      return;
    }

    let isCurrent = true;
    const loadGroupSummaries = async () => {
      setLoadingGroupSummaries(true);
      setGroupOverviewError('');
      try {
        const groupIds = groups.map((group) => group.id);
        const [expenseResult, memberResult] = await Promise.all([
          supabase
            .from('expenses')
            .select('group_id, amount, paid_by, created_by, user_id, split_member_ids')
            .in('group_id', groupIds),
          supabase
            .from('group_members')
            .select('group_id, user_id')
            .in('group_id', groupIds),
        ]);
        if (expenseResult.error || memberResult.error) {
          if (isCurrent) setGroupOverviewError('We couldn’t load group summaries. Run the latest Supabase schema files and try again.');
          return;
        }

        const memberships = memberResult.data || [];
        const memberIds = [...new Set(memberships.map((member) => member.user_id))];
        let names = {};
        if (memberIds.length) {
          const { data: profiles, error } = await supabase
            .from('profiles')
            .select('id, full_name')
            .in('id', memberIds);
          if (error) {
            if (isCurrent) setGroupOverviewError('We couldn’t load group member names. Please try again.');
            return;
          }
          names = Object.fromEntries((profiles || []).map((profile) => [profile.id, profile.full_name]));
        }

        const summaries = {};
        for (const group of groups) {
          const groupExpenses = (expenseResult.data || []).filter((expense) => expense.group_id === group.id);
          const groupMemberships = memberships.filter((member) => member.group_id === group.id);
          let netBalance = 0;

          for (const expense of groupExpenses) {
            const participantIds = Array.isArray(expense.split_member_ids) ? expense.split_member_ids : [];
            const userShare = participantIds.length
              ? getEqualShares(Number(expense.amount), participantIds).find((share) => share.userId === session.user.id)?.amount
              : null;
            if (userShare === null || userShare === undefined) continue;

            const payerId = getExpensePayerId(expense, groupMemberships, names);
            if (!payerId) continue;

            const amount = Number(expense.amount);
            netBalance += payerId === session.user.id ? amount - userShare : -userShare;
          }

          const net = Math.round(netBalance * 100) / 100;
          summaries[group.id] = {
            total: groupExpenses.reduce((sum, expense) => sum + Number(expense.amount || 0), 0),
            expenseCount: groupExpenses.length,
            memberCount: groupMemberships.length,
            youGet: Math.max(net, 0),
            youPay: Math.max(-net, 0),
          };
        }

        if (isCurrent) setGroupSummaries(summaries);
      } catch {
        if (isCurrent) setGroupOverviewError('We couldn’t load group summaries. Please try again.');
      } finally {
        if (isCurrent) setLoadingGroupSummaries(false);
      }
    };

    loadGroupSummaries();
    return () => { isCurrent = false; };
  }, [session, groups]);

  useEffect(() => {
    if (!session || !pendingInviteCode || joiningInviteRef.current === pendingInviteCode) return;
    joiningInviteRef.current = pendingInviteCode;
    let isCurrent = true;

    const joinInvitedGroup = async () => {
      setActionError('');
      setActionNotice('');
      try {
        const { data: joinedGroupId, error } = await supabase.rpc('join_group', { code: pendingInviteCode });
        if (error) {
          if (isCurrent) {
            joiningInviteRef.current = '';
            setActionError(
              ['PGRST202', '42883', '42501'].includes(error.code)
                ? 'Group invitations need the latest database setup. Run supabase/schema_hour6.sql in your Supabase SQL Editor.'
                : 'We couldn’t join this group from the invite. Check the link or ask the group owner for a fresh one.'
            );
          }
          return;
        }
        await loadGroups();
        if (!isCurrent) return;
        setGroupId(joinedGroupId);
        setPendingInviteCode('');
        const url = new URL(window.location.href);
        url.searchParams.delete('join');
        window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
        setActionNotice('You joined the invited group.');
      } catch {
        if (isCurrent) {
          joiningInviteRef.current = '';
          setActionError('We couldn’t join this group from the invite. Please try again or enter the invite code manually.');
        }
      }
    };

    joinInvitedGroup();
    return () => { isCurrent = false; };
  }, [session, pendingInviteCode]);

  useEffect(() => {
    if (!session || !groupId) {
      setExpenses([]);
      setProfileNames({});
      setExpensesError('');
      setLoadingExpenses(false);
      return;
    }

    let isCurrent = true;
    const loadExpenses = async () => {
      setLoadingExpenses(true);
      setExpensesError('');
      setExpenses([]);
      setProfileNames({});
      try {
        const { data, error } = await supabase.from('expenses').select('*').eq('group_id', groupId).order('created_at');
        if (error) {
          if (isCurrent) setExpensesError('We couldn’t load your expenses. Please try again.');
          return;
        }
        const rows = data || [];
        const userIds = [...new Set(rows.flatMap((expense) => [
          expense.created_by || expense.user_id,
          ...(expense.split_member_ids || []),
        ]).filter(Boolean))];
        let names = {};
        if (userIds.length) {
          const { data: profiles, error: profilesError } = await supabase
            .from('profiles')
            .select('id, full_name')
            .in('id', userIds);
          if (profilesError) {
            if (isCurrent) setExpensesError('We couldn’t load expense authors. Run the updated Supabase schema files and try again.');
            return;
          }
          names = Object.fromEntries((profiles || []).map((profile) => [profile.id, profile.full_name]));
        }
        if (isCurrent) {
          setExpenses(rows);
          setProfileNames(names);
        }
      } catch {
        if (isCurrent) setExpensesError('We couldn’t load your expenses. Please try again.');
      } finally {
        if (isCurrent) setLoadingExpenses(false);
      }
    };

    loadExpenses();
    return () => { isCurrent = false; };
  }, [session, groupId]);

  useEffect(() => {
    if (!session || !groupId) {
      setGroupMembers([]);
      setSelectedMemberIds([]);
      setMembersError('');
      setLoadingMembers(false);
      return;
    }

    let isCurrent = true;
    const loadMembers = async () => {
      setGroupMembers([]);
      setSelectedMemberIds([]);
      setMembersError('');
      setLoadingMembers(true);
      try {
        const { data: memberships, error } = await supabase
          .from('group_members')
          .select('user_id, joined_at')
          .eq('group_id', groupId)
          .order('joined_at');
        if (error) {
          if (isCurrent) setMembersError('We couldn’t load group members. Run the updated supabase/schema_hour6.sql and try again.');
          return;
        }

        const memberIds = (memberships || []).map((membership) => membership.user_id);
        let names = {};
        if (memberIds.length) {
          const { data: profiles, error: profilesError } = await supabase
            .from('profiles')
            .select('id, full_name')
            .in('id', memberIds);
          if (profilesError) {
            if (isCurrent) setMembersError('We couldn’t load group member names. Run the updated Supabase schema files and try again.');
            return;
          }
          names = Object.fromEntries((profiles || []).map((profile) => [profile.id, profile.full_name]));
        }

        if (isCurrent) {
          const members = memberIds.map((userId) => ({
            userId,
            name: names[userId]
              || (userId === session.user.id ? session.user.user_metadata?.full_name : null)
              || (userId === session.user.id ? 'You' : 'Group member'),
          }));
          setGroupMembers(members);
          setSelectedMemberIds(memberIds);
          setProfileNames((current) => ({ ...current, ...names }));
        }
      } catch {
        if (isCurrent) setMembersError('We couldn’t load group members. Please try again.');
      } finally {
        if (isCurrent) setLoadingMembers(false);
      }
    };

    loadMembers();
    return () => { isCurrent = false; };
  }, [session, groupId]);

  useEffect(() => {
    if (chatFeedRef.current && !loadingExpenses) {
      chatFeedRef.current.scrollTop = chatFeedRef.current.scrollHeight;
    }
  }, [groupId, loadingExpenses, expenses.length]);

  const signUp = async (event) => {
    event.preventDefault();
    setAuthMsg('');
    const nameError = getFullNameError(fullName);
    if (nameError) {
      setFullNameError(nameError);
      return;
    }
    setFullNameError('');
    if (!/^\d{10}$/.test(mobileNumber)) {
      setAuthMsg('Enter a valid 10-digit Indian mobile number.');
      return;
    }
    try {
      const { error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: {
            full_name: normalizeFullName(fullName),
            mobile_number: `+91${mobileNumber}`,
          },
          emailRedirectTo: window.location.href,
        },
      });
      if (error) {
        const message = error.message.toLowerCase().includes('database error saving new user')
          ? 'Supabase could not save your profile. Run the updated supabase/schema.sql in your Supabase SQL Editor, then try again.'
          : error.message;
        setAuthMsg(message);
      } else {
        setAuthMsg('Account created. Check your email if confirmation is required.');
      }
    } catch {
      setAuthMsg('We couldn’t create your account. Please try again.');
    }
  };
  const signIn = async (event) => {
    event.preventDefault();
    setAuthMsg('');
    try {
      const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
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

  const createGroup = () => {
    setNewGroupName('');
    setCreateGroupError('');
    setIsCreateGroupOpen(true);
  };

  const submitCreateGroup = async (event) => {
    event.preventDefault();
    const name = newGroupName.trim();
    if (!name) {
      setCreateGroupError('Enter a name for your group.');
      return;
    }

    setCreateGroupError('');
    setCreatingGroup(true);
    try {
      const { data: newGroupId, error } = await supabase.rpc('create_group', {
        group_name: name,
      });
      if (error) {
        setCreateGroupError(
          ['PGRST202', '42883', '42501'].includes(error.code)
            ? 'Group creation needs the latest database setup. Run supabase/schema_hour6.sql in your Supabase SQL Editor.'
            : `We couldn’t create that group: ${error.message}`
        );
        return;
      }
      await loadGroups();
      setGroupId(newGroupId);
      setIsCreateGroupOpen(false);
      setNewGroupName('');
    } catch {
      setCreateGroupError('We couldn’t create that group. Please try again.');
    } finally {
      setCreatingGroup(false);
    }
  };

  const joinGroupWithCode = async (code) => {
    const inviteCode = code.trim();
    if (!inviteCode) {
      setActionError('Enter a group invite code.');
      return;
    }
    setActionError('');
    try {
      const { data, error } = await supabase.rpc('join_group', { code: inviteCode });
      if (error) {
        setActionError(
          ['PGRST202', '42883', '42501'].includes(error.code)
            ? 'Group invitations need the latest database setup. Run supabase/schema_hour6.sql in your Supabase SQL Editor.'
            : 'We couldn’t join that group. Check the code and try again.'
        );
        return;
      }
      await loadGroups();
      setGroupId(data);
      setActiveTab('groups');
    } catch {
      setActionError('We couldn’t join that group. Please try again.');
    }
  };

  const joinGroup = async () => {
    const code = prompt('Enter the group code:');
    if (code) await joinGroupWithCode(code);
  };

  const shareGroupInvite = async (group = currentGroup) => {
    if (!group?.join_code) {
      setActionError('We couldn’t create an invite because this group’s invite code is unavailable.');
      return;
    }
    const groupName = typeof group.name === 'string' && group.name.trim()
      ? group.name.trim()
      : 'my group';
    const inviteUrl = new URL('/', window.location.origin);
    inviteUrl.search = '';
    inviteUrl.hash = '';
    inviteUrl.searchParams.set('join', group.join_code);
    const message = `Join my SplitSmart group "${groupName}" to track shared expenses together.`;
    setActionError('');
    setActionNotice('');

    if (navigator.share) {
      try {
        await navigator.share({ title: `Join ${groupName} on SplitSmart`, text: message, url: inviteUrl.toString() });
        setActionNotice('Invitation shared.');
        return;
      } catch (error) {
        if (error.name === 'AbortError') return;
      }
    }

    try {
      await navigator.clipboard.writeText(`${message}\n${inviteUrl.toString()}`);
      setActionNotice('Invite message copied. Share it with your group.');
    } catch {
      setActionError('We couldn’t copy the invitation. Please share the group invite code instead.');
    }
  };

  const currentGroup = groups.find((g) => g.id === groupId);
  const currentGroupIcon = currentGroup ? getGroupIcon(currentGroup.name) : null;
  const isGroupAdmin = currentGroup?.created_by === session?.user?.id;
  const filteredGroups = groups
    .filter((group) => group.name.toLocaleLowerCase().includes(groupSearch.trim().toLocaleLowerCase()));
  const groupBalanceTotals = Object.values(groupSummaries).reduce((totals, summary) => ({
    youGet: totals.youGet + summary.youGet,
    youPay: totals.youPay + summary.youPay,
  }), { youGet: 0, youPay: 0 });
  const categoryFilteredExpenses = activeTab === 'home' && categoryFilter
    ? expenses.filter((expense) => getExpenseCategory(expense) === categoryFilter)
    : expenses;
  const totalSpent = categoryFilteredExpenses.reduce((sum, expense) => sum + Number(expense.amount || 0), 0);
  const summaryMemberId = session?.user?.id;
  const currentUserShare = categoryFilteredExpenses.reduce((sum, expense) => {
    const shares = Array.isArray(expense.split_member_ids) && expense.split_member_ids.length
      ? getEqualShares(Number(expense.amount), expense.split_member_ids)
      : [];
    return sum + (shares.find((share) => share.userId === summaryMemberId)?.amount || 0);
  }, 0);
  const summaryShareCount = categoryFilteredExpenses.filter((expense) => (
    Array.isArray(expense.split_member_ids) && expense.split_member_ids.includes(summaryMemberId)
  )).length;
  const summaryShareLabel = 'Your share';
  const currentGroupBalance = getCurrentUserGroupBalance(expenses, groupMembers, profileNames, session?.user?.id);
  const currentGroupBalanceLabel = currentGroupBalance.amount > 0
    ? 'You get'
    : currentGroupBalance.amount < 0
      ? 'You pay'
      : currentGroupBalance.hasSplits ? 'Settled' : 'Balance';
  const currentGroupBalanceCounterparts = currentGroupBalance.counterpartBalances
    .filter((balance) => currentGroupBalance.amount > 0 ? balance.amount > 0 : balance.amount < 0)
    .map((balance) => (
      profileNames[balance.userId]
      || groupMembers.find((member) => member.userId === balance.userId)?.name
      || 'Group member'
    ))
    .join(', ');
  const currentGroupBalanceDetail = currentGroupBalance.amount > 0
    ? `From ${currentGroupBalanceCounterparts || 'group members'}`
    : currentGroupBalance.amount < 0
      ? `To ${currentGroupBalanceCounterparts || 'group members'}`
      : currentGroupBalance.hasSplits ? 'All settled' : 'No split recorded';
  const displayName = session?.user?.user_metadata?.full_name
    || profileNames[session?.user?.id]
    || 'Account';
  const displayInitials = displayName
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();

  const addExpense = async () => {
    const t = text.trim();
    if (!t) {
      setActionError('Enter an expense and amount, such as “Dinner 1200”.');
      return;
    }
    const splitMemberIds = groupMembers
      .filter((member) => selectedMemberIds.includes(member.userId))
      .map((member) => member.userId);
    if (!splitMemberIds.length) {
      setActionError('Select at least one group member to split this expense.');
      return;
    }
    if (!groupId || addingExpenseRef.current) return;
    addingExpenseRef.current = true;
    setAddingExpense(true);
    setActionError('');
    try {
      const response = await fetch('/api/split', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sentence: t }),
      });
      const split = await response.json();
      if (!response.ok || split.error) {
        setActionError('We couldn’t process that expense. Include the amount with the title, e.g. “Dinner 1200”, and try again.');
        return;
      }
      const amount = parseExpenseAmount(String(split.amount ?? ''));
      if (amount === null) {
        setActionError('We couldn’t read a valid amount. Include a positive amount with up to 2 decimal places.');
        return;
      }
      const name = typeof split.description === 'string' && split.description.trim()
        ? split.description.trim()
        : t;
      const paidBy = typeof split.paidBy === 'string' && split.paidBy.trim()
        ? split.paidBy.trim()
        : 'You';
      const category = expenseCategories.includes(expenseCategory) ? expenseCategory : 'Other';
      const { data: expense, error } = await supabase.from('expenses')
        .insert({
          user_id: session.user.id,
          created_by: session.user.id,
          group_id: groupId,
          name,
          paid_by: paidBy,
          amount,
          category,
          split_member_ids: splitMemberIds,
        })
        .select()
        .single();
      if (error) {
        const schemaErrorCodes = ['42703', 'PGRST204', 'PGRST205'];
        const message = error.code === '42501'
          ? 'Supabase blocked this save. Run the updated supabase/schema_hour6.sql in your SQL Editor, then try again.'
          : schemaErrorCodes.includes(error.code)
            ? 'Your Supabase database schema is out of date. Run supabase/schema.sql and then supabase/schema_hour6.sql in your SQL Editor.'
            : `We couldn’t save that expense: ${error.message}`;
        setActionError(message);
        return;
      }
      setExpenses((list) => [...list, expense]);
      setProfileNames((names) => ({
        ...names,
        [session.user.id]: names[session.user.id] || session.user.user_metadata?.full_name || 'You',
      }));
      setText('');
      setSplitMenuOpen(false);
    } catch {
      setActionError('We couldn’t add that expense. Please try again.');
    }
    finally {
      addingExpenseRef.current = false;
      setAddingExpense(false);
    }
  };

  const beginExpenseEdit = (expense) => {
    if (expense.user_id !== session.user.id) return;
    setEditingExpenseId(expense.id);
    setEditTitle(expense.name);
    setEditAmount(String(expense.amount));
    setEditCategory(getExpenseCategory(expense));
    setActionError('');
  };

  const saveExpenseEdit = async (expense) => {
    const name = editTitle.trim();
    const amount = parseExpenseAmount(editAmount);
    if (!name) {
      setActionError('Enter an expense title.');
      return;
    }
    if (amount === null) {
      setActionError('Enter an amount greater than zero, with no more than 2 decimal places.');
      return;
    }
    if (!editCategory) {
      setActionError('Choose a category for this expense.');
      return;
    }
    if (busyExpenseId || expense.user_id !== session.user.id) return;
    setBusyExpenseId(expense.id);
    setActionError('');
    try {
      const { data: updatedExpense, error } = await supabase.from('expenses')
        .update({ name, amount, category: editCategory })
        .eq('id', expense.id)
        .eq('user_id', session.user.id)
        .select()
        .single();
      if (error) {
        setActionError(error.code === 'PGRST116' || error.code === '42501'
          ? 'Only the person who added an expense can edit it. Check the updated expense policies in schema_hour6.sql.'
          : `We couldn’t update that expense: ${error.message}`);
        return;
      }
      setExpenses((list) => list.map((item) => item.id === expense.id ? updatedExpense : item));
      setEditingExpenseId('');
    } catch {
      setActionError('We couldn’t update that expense. Please try again.');
    } finally {
      setBusyExpenseId('');
    }
  };

  const removeExpense = async (id) => {
    const expense = expenses.find((item) => item.id === id);
    if (!expense || expense.user_id !== session.user.id || busyExpenseId) return;
    if (!window.confirm('Delete this expense?')) return;
    setBusyExpenseId(id);
    setActionError('');
    try {
      const { error } = await supabase.from('expenses')
        .delete()
        .eq('id', id)
        .eq('user_id', session.user.id)
        .select('id')
        .single();
      if (error) {
        setActionError(error.code === 'PGRST116' || error.code === '42501'
          ? 'Only the person who added an expense can delete it. Check the updated expense policies in schema_hour6.sql.'
          : `We couldn’t delete that expense: ${error.message}`);
        return;
      }
      setExpenses((list) => list.filter((e) => e.id !== id));
      if (editingExpenseId === id) setEditingExpenseId('');
    } catch {
      setActionError('We couldn’t remove that expense. Please try again.');
    } finally {
      setBusyExpenseId('');
    }
  };

  const removeGroupMember = async (member) => {
    if (!isGroupAdmin || member.userId === session.user.id || groupActionBusy) return;
    if (!window.confirm(`Remove ${member.name} from this group?`)) return;
    setGroupActionBusy(`remove:${member.userId}`);
    setActionError('');
    setActionNotice('');
    try {
      const { error } = await supabase.rpc('remove_group_member', {
        p_group_id: groupId,
        p_user_id: member.userId,
      });
      if (error) {
        setActionError('We couldn’t remove this member. Run the latest supabase/schema_hour6.sql and try again.');
        return;
      }
      setGroupMembers((members) => members.filter((item) => item.userId !== member.userId));
      setSelectedMemberIds((memberIds) => memberIds.filter((userId) => userId !== member.userId));
      setActionNotice(`${member.name} was removed from the group.`);
    } catch {
      setActionError('We couldn’t remove this member. Please try again.');
    } finally {
      setGroupActionBusy('');
    }
  };

  const deleteGroup = async () => {
    if (!isGroupAdmin || !currentGroup || groupActionBusy) return;
    if (!window.confirm(`Delete "${currentGroup.name}" and all of its expenses? This cannot be undone.`)) return;
    setGroupActionBusy('delete');
    setActionError('');
    setActionNotice('');
    try {
      const { error } = await supabase.rpc('delete_group', { p_group_id: groupId });
      if (error) {
        setActionError('We couldn’t delete this group. Run the latest supabase/schema_hour6.sql and try again.');
        return;
      }
      const remainingGroups = groups.filter((group) => group.id !== groupId);
      setGroups(remainingGroups);
      setGroupId(remainingGroups[0]?.id || '');
      setGroupSummaries((summaries) => {
        const updated = { ...summaries };
        delete updated[groupId];
        return updated;
      });
      setCategoryFilter('');
      setActiveTab('groups');
      router.replace('/');
      setActionNotice('Group deleted.');
    } catch {
      setActionError('We couldn’t delete this group. Please try again.');
    } finally {
      setGroupActionBusy('');
    }
  };

  if (checking) return <main className="app-page"><div className="app-card">Loading…</div></main>;

  if (!session) {
    return (
      <main className="app-page auth-page">
        <div className="app-card auth-card">
          <div className="auth-brand">
            <div style={styles.brand}>
              <div style={styles.logo}>S</div>
              <div style={styles.title}>SplitSmart</div>
            </div>
            <span className="auth-brand-note">Shared spending, made simple</span>
          </div>
          <div className="auth-copy">
            <div className="auth-eyebrow">YOUR GROUP, IN SYNC</div>
            <h1>{authMode === 'signup' ? 'Make every expense easy.' : 'Welcome back.'}</h1>
            <p>
              {authMode === 'signup'
                ? 'Track group expenses, split fairly, and keep everyone on the same page.'
                : 'Sign in to pick up where your group left off.'}
            </p>
          </div>
          {pendingInviteCode && (
            <div style={styles.invitePrompt} role="status">
              Sign in or create an account to join this group.
            </div>
          )}
          <form className="auth-form" onSubmit={authMode === 'signup' ? signUp : signIn}>
            {authMode === 'signup' && (
              <>
                <input
                  className="auth-input"
                  style={styles.input2}
                  type="text"
                  autoComplete="name"
                  value={fullName}
                  onChange={(e) => {
                    const value = e.target.value.replace(/[^\p{L}\s]/gu, '');
                    setFullName(value);
                    if (fullNameError) setFullNameError(getFullNameError(value));
                  }}
                  onBlur={(e) => setFullNameError(getFullNameError(e.target.value))}
                  placeholder="Full name (first and last)"
                  aria-label="Full name"
                  aria-invalid={Boolean(fullNameError)}
                  required
                />
                {fullNameError && <div style={styles.fieldError} role="alert">{fullNameError}</div>}
                <div style={styles.phoneInput}>
                  <span style={styles.phoneCode} aria-hidden="true">+91</span>
                  <input
                    className="auth-input"
                    style={{ ...styles.input2, marginBottom: 10, flex: 1, minWidth: 0 }}
                    type="tel"
                    inputMode="numeric"
                    autoComplete="tel-national"
                    value={mobileNumber}
                    onChange={(e) => setMobileNumber(normalizeIndianMobile(e.target.value))}
                    placeholder="10-digit mobile number"
                    aria-label="10-digit Indian mobile number"
                    maxLength={10}
                    pattern="[0-9]{10}"
                    required
                  />
                </div>
              </>
            )}
            <input className="auth-input" style={styles.input2} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" required />
            <input className="auth-input" style={styles.input2} type="password" autoComplete={authMode === 'signup' ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)} placeholder={authMode === 'signup' ? 'Password (6+ characters)' : 'Password'} minLength={authMode === 'signup' ? 6 : undefined} required />
            <div style={{ display: 'flex', gap: 10, marginTop: 6 }}>
              <button className="auth-submit" style={styles.authBtn} type="submit">{authMode === 'signup' ? 'Create account' : 'Sign in'}</button>
            </div>
          </form>
          {authMsg && <div className="auth-message" role="alert">{authMsg}</div>}
          <p className="auth-switch" style={styles.authSwitch}>
            {authMode === 'signup' ? 'Already have an account?' : 'New to SplitSmart?'}{' '}
            <button
              className="auth-switch-button"
              style={styles.authSwitchButton}
              type="button"
              onClick={() => {
                setAuthMode(authMode === 'signup' ? 'signin' : 'signup');
                setAuthMsg('');
                setFullNameError('');
              }}
            >
              {authMode === 'signup' ? 'Sign in' : 'Create account'}
            </button>
          </p>
        </div>
      </main>
    );
  }

  return (
    <main className="app-page app-dashboard-page">
      <div className={`app-card app-dashboard${activeTab === 'group-detail' ? ' app-open-group-view' : ''}`}>
        <div className="app-header app-dashboard-header">
          {activeTab === 'groups' ? (
            <h1 className="app-section-title">Groups</h1>
          ) : activeTab === 'members' ? (
            <h1 className="app-section-title">Members</h1>
          ) : activeTab === 'group-detail' && currentGroup ? (
            <div className="app-open-group-heading">
              <button
                className="app-open-group-back"
                type="button"
                aria-label="Back to groups"
                onClick={() => router.push('/')}
              >
                ‹
              </button>
              <button
                className="app-open-group-title"
                type="button"
                onClick={() => setActiveTab('members')}
                aria-label={`${currentGroup.name}, ${groupMembers.length} members. View members`}
              >
                <span className={`app-open-group-avatar app-open-group-avatar-${currentGroupIcon.kind}`} aria-hidden="true">{currentGroupIcon.icon}</span>
                <span className="app-open-group-copy">
                  <strong>{currentGroup.name}</strong>
                  <small>{groupMembers.length} {groupMembers.length === 1 ? 'member' : 'members'}</small>
                </span>
              </button>
            </div>
          ) : (
            <div className="app-brand" style={styles.brand}><div style={styles.logo}>S</div><div style={styles.title}>SplitSmart1.0</div></div>
          )}
          <div className="app-header-actions">
            <div className="app-account">
              <button
                className="app-account-toggle"
                type="button"
                aria-label="Account menu"
                aria-haspopup="menu"
                aria-expanded={accountMenuOpen}
                aria-controls="account-menu"
                onClick={() => setAccountMenuOpen((open) => !open)}
              >
                <span className="app-account-avatar">{displayInitials}</span>
              </button>
              {accountMenuOpen && (
                <div className="app-account-menu" id="account-menu" role="menu">
                  <div className="app-account-menu-name">{displayName}</div>
                  <div className="app-account-menu-email">{session.user.email}</div>
                  <button
                    className="app-signout-button"
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setAccountMenuOpen(false);
                      signOut();
                    }}
                  >
                    <span aria-hidden="true">↪</span> Sign out
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
        {actionError && <div style={styles.actionError} role="alert">{actionError}</div>}
        {actionNotice && <div style={styles.actionNotice} role="status">{actionNotice}</div>}

        {activeTab === 'home' && groups.length > 0 && (
          <div className="app-groups-tools app-category-tools">
            <label className="app-groups-search">
              <span aria-hidden="true">▦</span>
              <select
                className="app-home-group-filter"
                value={groupId}
                onChange={(event) => {
                  setGroupId(event.target.value);
                  setCategoryFilter('');
                }}
                aria-label="Choose group to view expenses"
              >
                {groups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
              </select>
            </label>
          </div>
        )}

        {activeTab === 'home' && groupId && (
          <div className="app-groups-tools app-category-tools">
            <label className="app-groups-search">
              <span aria-hidden="true">⌕</span>
              <select
                className="app-category-filter"
                value={categoryFilter}
                onChange={(event) => setCategoryFilter(event.target.value)}
                aria-label="Filter expenses by category"
              >
                <option value="">Search by category</option>
                {expenseCategories.map((category) => <option key={category} value={category}>{category}</option>)}
              </select>
            </label>
          </div>
        )}

        {activeTab === 'members' && (
          <div className="app-group-bar app-dashboard-group">
            <div className="app-group-heading">
              <div className="app-group-avatar" aria-hidden="true">🏠</div>
              <div className="app-group-title">
                <select
                  className="app-group-select"
                  value={groupId}
                  onChange={(event) => {
                    setGroupId(event.target.value);
                    setCategoryFilter('');
                    setSplitMenuOpen(false);
                  }}
                  aria-label="Choose expense group"
                >
                  {groups.length === 0 && <option value="">{groupsError ? 'Groups unavailable' : 'No groups yet'}</option>}
                  {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                </select>
                <span>{loadingMembers ? 'Loading members…' : `${groupMembers.length} ${groupMembers.length === 1 ? 'member' : 'members'}`}</span>
              </div>
            </div>
            {activeTab === 'members' && (
              <div className="app-group-actions">
                <button className="app-group-action" type="button" onClick={createGroup}>+ New group</button>
                <button className="app-group-action" type="button" onClick={joinGroup}>Join group</button>
              </div>
            )}
          </div>
        )}
        {groupsError && (
          <div style={styles.groupsError} role="alert">
            <span>{groupsError}</span>
            <button style={styles.retry} onClick={loadGroups}>Retry</button>
          </div>
        )}
        {activeTab === 'home' && currentGroup && (
          <div className="app-invite-code app-dashboard-invite">
            <span>Invite code <b>{currentGroup.join_code}</b></span>
            <button type="button" onClick={() => shareGroupInvite()}>Share invite</button>
          </div>
        )}

        {activeTab === 'groups' ? (
          <section className="app-groups-page">
            <div className="app-groups-tools">
              <label className="app-groups-search">
                <span aria-hidden="true">⌕</span>
                <input
                  type="search"
                  value={groupSearch}
                  onChange={(event) => setGroupSearch(event.target.value)}
                  placeholder="Search groups"
                  aria-label="Search groups"
                />
              </label>
            </div>
            <section className="app-groups-summary" aria-label="Your group balances">
              <div className="app-groups-balance app-groups-balance-get">
                <strong>{loadingGroupSummaries || groupOverviewError ? '—' : inr(groupBalanceTotals.youGet)}</strong>
                <span>You get</span>
              </div>
              <div className="app-groups-balance app-groups-balance-pay">
                <strong>{loadingGroupSummaries || groupOverviewError ? '—' : inr(groupBalanceTotals.youPay)}</strong>
                <span>You pay</span>
              </div>
            </section>
            {groupOverviewError && <div className="app-groups-error" role="alert">{groupOverviewError}</div>}
            <div className="app-groups-join">
              <button type="button" onClick={joinGroup}>Join with invite code</button>
            </div>
            <div className="app-groups-list" aria-busy={loadingGroupSummaries}>
              {loadingGroupSummaries ? (
                <div className="app-group-list-status" role="status">
                  <span className="app-spinner" aria-hidden="true" />
                  <span>Loading your groups…</span>
                </div>
              ) : groups.length === 0 ? (
                <div className="app-group-list-status" role="status">
                  <strong>No groups yet</strong>
                  <span>Create a group or join one with an invite code.</span>
                </div>
              ) : filteredGroups.length === 0 ? (
                <div className="app-group-list-status" role="status">No groups match that search.</div>
              ) : filteredGroups.map((group) => {
                const summary = groupSummaries[group.id];
                const groupIcon = getGroupIcon(group.name);
                const balanceLabel = !summary
                  ? 'Summary unavailable'
                  : summary.expenseCount === 0
                    ? 'No entries yet'
                    : summary.youGet > 0
                      ? `${inr(summary.youGet)} · You get`
                      : summary.youPay > 0
                        ? `${inr(summary.youPay)} · You pay`
                        : 'Settled';
                return (
                  <article className="app-group-card" key={group.id}>
                    <button
                      className="app-group-card-open"
                      type="button"
                      onClick={() => {
                        router.push(`/groups/${encodeURIComponent(group.id)}`);
                      }}
                    >
                      <span className={`app-group-card-avatar app-group-card-avatar-${groupIcon.kind}`} aria-hidden="true">
                        {groupIcon.icon}
                      </span>
                      <span className="app-group-card-main">
                        <strong>{group.name}</strong>
                        <small>
                          {summary ? summary.memberCount : '—'} {summary?.memberCount === 1 ? 'member' : 'members'}
                          {' · '}{summary ? `${inr(summary.total)} total` : 'Summary unavailable'}
                        </small>
                      </span>
                      <span className={`app-group-card-balance${summary?.youGet ? ' app-balance-positive' : ''}${summary?.youPay ? ' app-balance-negative' : ''}`}>
                        {balanceLabel}
                      </span>
                    </button>
                    <button
                      className="app-group-card-share"
                      type="button"
                      onClick={() => shareGroupInvite(group)}
                      aria-label={`Share ${group.name} invitation`}
                    >
                      Share
                    </button>
                  </article>
                );
              })}
            </div>
            <button className="app-group-fab" type="button" onClick={createGroup} aria-label="Create group">+</button>
          </section>
        ) : activeTab === 'members' ? (
          <section className="app-members-page">
            {!groupId ? (
              <div className="app-group-list-status">
                <strong>No group selected</strong>
                <span>Create or join a group to view its members.</span>
              </div>
            ) : (
              <>
                <div className="app-members-heading">
                  <div>
                    <h2>Members</h2>
                    <span>{loadingMembers ? 'Loading members…' : `${groupMembers.length} ${groupMembers.length === 1 ? 'member' : 'members'}`}</span>
                  </div>
                  <div className="app-members-actions">
                    {currentGroup && <button type="button" onClick={() => shareGroupInvite()}>Share invite</button>}
                    {isGroupAdmin && (
                      <button
                        className="app-danger-action"
                        type="button"
                        disabled={Boolean(groupActionBusy)}
                        onClick={deleteGroup}
                      >
                        {groupActionBusy === 'delete' ? 'Deleting…' : 'Delete group'}
                      </button>
                    )}
                  </div>
                </div>
                {loadingMembers ? (
                  <div className="app-group-list-status" role="status">Loading group members…</div>
                ) : membersError ? (
                  <div className="app-groups-error" role="alert">{membersError}</div>
                ) : groupMembers.length === 0 ? (
                  <div className="app-group-list-status">No members found in this group.</div>
                ) : (
                  <div className="app-members-list">
                    {groupMembers.map((member) => (
                      <article className="app-member-card" key={member.userId}>
                        <span className="app-member-avatar">
                          {member.name.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase()}
                        </span>
                        <span className="app-member-card-info">
                          <strong>{member.name}{member.userId === session.user.id ? ' (You)' : ''}</strong>
                          <small>{member.userId === currentGroup?.created_by ? 'Group admin' : 'Group member'}</small>
                        </span>
                        {isGroupAdmin && member.userId !== session.user.id && (
                          <button
                            className="app-member-remove"
                            type="button"
                            disabled={Boolean(groupActionBusy)}
                            onClick={() => removeGroupMember(member)}
                          >
                            {groupActionBusy === `remove:${member.userId}` ? 'Removing…' : 'Remove'}
                          </button>
                        )}
                      </article>
                    ))}
                  </div>
                )}
              </>
            )}
          </section>
        ) : (activeTab === 'home' || activeTab === 'group-detail') && groupId ? (
          <>
            <section className={`app-summary${activeTab === 'group-detail' ? ' app-detail-summary' : ''}`} aria-label="Group expense summary">
              <article className="app-summary-card app-summary-spent">
                <span>{activeTab === 'group-detail' ? 'Spent' : categoryFilter ? 'Matching spend' : 'Total spent'}</span>
                <strong>{inr(totalSpent)}</strong>
                <small>{categoryFilteredExpenses.length} {categoryFilteredExpenses.length === 1 ? 'expense' : 'expenses'}</small>
              </article>
              {activeTab === 'group-detail' ? (
                <article className={`app-summary-card app-summary-share${currentGroupBalance.amount < 0 ? ' app-summary-owe' : ''}`}>
                  <span>{currentGroupBalanceLabel}</span>
                  <strong>{currentGroupBalance.hasSplits ? inr(Math.abs(currentGroupBalance.amount)) : '—'}</strong>
                  <small>{currentGroupBalanceDetail}</small>
                </article>
              ) : (
                <article className="app-summary-card app-summary-share">
                  <span>{summaryShareLabel}</span>
                  <strong>{summaryShareCount ? inr(currentUserShare) : '—'}</strong>
                  <small>{summaryShareCount ? 'Across the expenses shown' : 'No split recorded'}</small>
                </article>
              )}
            </section>
            <div className="app-chat-feed" ref={chatFeedRef} aria-busy={loadingExpenses}>
              {loadingExpenses ? (
                <div className="app-chat-status" role="status">
                  <span className="app-spinner" aria-hidden="true" />
                  <span>Loading expenses…</span>
                </div>
              ) : expensesError ? (
                <div className="app-chat-status app-chat-error" role="alert">{expensesError}</div>
              ) : expenses.length === 0 ? (
                <div className="app-chat-empty" role="status">
                  <span className="app-empty-icon" aria-hidden="true">✦</span>
                  <strong>No expenses yet</strong>
                  <span>Start the conversation with your first group expense.</span>
                </div>
              ) : categoryFilteredExpenses.length === 0 ? (
                <div className="app-chat-empty" role="status">
                  <span className="app-empty-icon" aria-hidden="true">⌕</span>
                  <strong>No matching expenses</strong>
                  <span>{categoryFilter ? 'Try a different category or select Search by category to show all expenses.' : 'There are no expenses to show.'}</span>
                </div>
              ) : categoryFilteredExpenses.map((e) => {
                const canManage = e.user_id === session.user.id;
                const creatorId = e.created_by || e.user_id;
                const isCreator = creatorId === session.user.id;
                const addedBy = profileNames[creatorId]
                  || (isCreator ? session.user.user_metadata?.full_name : null)
                  || (isCreator ? 'You' : 'Profile unavailable');
                const paidBy = e.paid_by === 'You' && !isCreator ? addedBy : e.paid_by;
                const splitShares = Array.isArray(e.split_member_ids)
                  ? getEqualShares(Number(e.amount), e.split_member_ids)
                  : [];
                const payerId = getExpensePayerId(e, groupMembers, profileNames);
                const userShare = splitShares.find((share) => share.userId === session.user.id);
                const settlementDetails = payerId === session.user.id
                  ? splitShares
                    .filter((share) => share.userId !== session.user.id)
                    .map((share) => {
                      const memberName = profileNames[share.userId]
                        || groupMembers.find((member) => member.userId === share.userId)?.name
                        || 'Group member';
                      return `${memberName} has to pay you ${inr(share.amount)}`;
                    })
                  : payerId && userShare
                    ? [`You owe ${profileNames[payerId] || groupMembers.find((member) => member.userId === payerId)?.name || 'Group member'} ${inr(userShare.amount)}`]
                    : [];

                if (editingExpenseId === e.id) {
                  return (
                    <div key={e.id} className="app-edit-bubble">
                      <div className="app-edit-heading">Edit expense</div>
                        <input
                          style={styles.editTitle}
                          value={editTitle}
                          onChange={(event) => setEditTitle(event.target.value)}
                          onKeyDown={(event) => event.key === 'Enter' && saveExpenseEdit(e)}
                          aria-label="Edit expense title"
                        />
                        <div className="app-edit-controls">
                          <input
                            style={styles.editAmount}
                            type="text"
                            inputMode="decimal"
                            value={editAmount}
                            onChange={(event) => setEditAmount(event.target.value)}
                            onKeyDown={(event) => event.key === 'Enter' && saveExpenseEdit(e)}
                            aria-label="Edit expense amount in rupees"
                          />
                          <select
                            style={styles.categorySelect}
                            value={editCategory}
                            onChange={(event) => setEditCategory(event.target.value)}
                            aria-label="Edit expense category"
                          >
                            <option value="">Choose a category</option>
                            {expenseCategories.map((category) => <option key={category} value={category}>{category}</option>)}
                          </select>
                          <button style={styles.itemAction} type="button" disabled={busyExpenseId === e.id} onClick={() => saveExpenseEdit(e)}>
                            {busyExpenseId === e.id ? 'Saving…' : 'Save'}
                          </button>
                          <button style={styles.itemAction} type="button" disabled={busyExpenseId === e.id} onClick={() => setEditingExpenseId('')}>
                            Cancel
                          </button>
                        </div>
                    </div>
                  );
                }

                return (
                  <article key={e.id} className={`app-message-row${isCreator ? ' app-message-own' : ''}${activeTab === 'group-detail' ? ' app-detail-message-row' : ''}`}>
                    <div className="app-message-avatar" aria-hidden="true">{(addedBy[0] || 'M').toUpperCase()}</div>
                    <div className="app-expense-bubble">
                      <div className="app-expense-bubble-top">
                        <div className="app-expense-name">{e.name}</div>
                        <strong className="app-expense-amount">{inr(e.amount)}</strong>
                      </div>
                      <div className="app-expense-byline">
                        {paidBy === 'You' ? 'You paid' : `Paid by ${paidBy}`}
                        {' · '}{getExpenseCategory(e)}
                        {' · '}{splitShares.length ? `${splitShares.length} person split` : 'Not split'}
                      </div>
                      {splitShares.length > 0 && (
                        <>
                          {userShare && (
                            <div className="app-your-share">
                              Your share <strong>{inr(userShare.amount)}</strong>
                            </div>
                          )}
                          <div className="app-expense-split">
                            Split with {splitShares.map(({ userId }) => (
                              profileNames[userId]
                                || groupMembers.find((member) => member.userId === userId)?.name
                                || (userId === session.user.id ? 'You' : 'Group member')
                            )).join(' · ')}
                          </div>
                          {activeTab === 'group-detail' && settlementDetails.map((detail) => (
                            <div className="app-settlement" key={detail}>{detail}</div>
                          ))}
                        </>
                      )}
                      <div className="app-expense-time">{formatDateTime(e.created_at)}</div>
                      {canManage && (
                        <div className="app-message-actions">
                          <button type="button" disabled={Boolean(busyExpenseId)} onClick={() => beginExpenseEdit(e)}>Edit</button>
                          <button type="button" disabled={Boolean(busyExpenseId)} onClick={() => removeExpense(e.id)}>
                            {busyExpenseId === e.id ? 'Deleting…' : 'Delete'}
                          </button>
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
            {membersError && <div className="app-member-alert" role="alert">{membersError}</div>}
            <div className="app-composer">
              {splitMenuOpen && (
                <div className="app-split-menu">
                  <div className="app-split-menu-title">Split this expense equally</div>
                  {loadingMembers ? (
                    <div className="app-member-status">Loading members…</div>
                  ) : groupMembers.map((member) => (
                    <label className="app-split-option" key={member.userId}>
                      <input
                        type="checkbox"
                        checked={selectedMemberIds.includes(member.userId)}
                        onChange={(event) => setSelectedMemberIds((current) => (
                          event.target.checked
                            ? [...new Set([...current, member.userId])]
                            : current.filter((userId) => userId !== member.userId)
                        ))}
                        disabled={addingExpense}
                      />
                      <span>{member.name}{member.userId === session.user.id ? ' (You)' : ''}</span>
                    </label>
                  ))}
                </div>
              )}
              <div className="app-composer-tools">
                <button
                  className="app-split-toggle"
                  type="button"
                  aria-expanded={splitMenuOpen}
                  onClick={() => setSplitMenuOpen((open) => !open)}
                  disabled={loadingMembers || Boolean(membersError)}
                >
                  <span aria-hidden="true">♧</span>
                  Split with {selectedMemberIds.length} of {groupMembers.length}
                  <span className="app-composer-chevron" aria-hidden="true">⌃</span>
                </button>
                <label className="app-expense-category-picker">
                  <span>Category</span>
                  <select
                    value={expenseCategory}
                    onChange={(event) => setExpenseCategory(event.target.value)}
                    disabled={addingExpense}
                    aria-label="Choose expense category"
                  >
                    {expenseCategories.map((category) => <option key={category} value={category}>{category}</option>)}
                  </select>
                </label>
              </div>
              <div className="app-composer-input">
                <span className="app-composer-sparkle" aria-hidden="true">✦</span>
                <input
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                  onKeyDown={(event) => event.key === 'Enter' && addExpense()}
                  placeholder="Log an expense or say something…"
                  aria-label="Expense, category, and amount"
                  disabled={loadingMembers || Boolean(membersError)}
                />
                <button
                  className="app-composer-add"
                  type="button"
                  onClick={addExpense}
                  disabled={addingExpense || loadingMembers || !groupMembers.length || Boolean(membersError)}
                  aria-label={addingExpense ? 'Adding expense' : 'Add expense'}
                  aria-busy={addingExpense}
                >
                  {addingExpense
                    ? <span className="app-spinner app-spinner-on-primary" aria-hidden="true" />
                    : <span aria-hidden="true">+</span>}
                </button>
              </div>
            </div>
          </>
        ) : (
          <div className="app-chat-empty app-no-group">
            <span className="app-empty-icon" aria-hidden="true">✦</span>
            <strong>Create a group or join one</strong>
            <span>Then add expenses and split them together.</span>
          </div>
        )}
        {isCreateGroupOpen && (
          <div
            className="app-dialog-backdrop"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget && !creatingGroup) {
                setIsCreateGroupOpen(false);
              }
            }}
          >
            <section
              className="app-dialog-card"
              role="dialog"
              aria-modal="true"
              aria-labelledby="create-group-title"
              aria-describedby="create-group-description"
            >
              <button
                className="app-dialog-close"
                type="button"
                aria-label="Close dialog"
                disabled={creatingGroup}
                onClick={() => setIsCreateGroupOpen(false)}
              >
                ×
              </button>
              <div className="app-dialog-icon" aria-hidden="true">👥</div>
              <h2 id="create-group-title">Create a group</h2>
              <p id="create-group-description">Give your group a name to start sharing expenses.</p>
              <form className="app-dialog-form" onSubmit={submitCreateGroup}>
                <label htmlFor="create-group-name">Group name</label>
                <input
                  id="create-group-name"
                  type="text"
                  value={newGroupName}
                  onChange={(event) => setNewGroupName(event.target.value)}
                  placeholder="e.g. Goa Trip"
                  maxLength={60}
                  autoFocus
                  required
                />
                {createGroupError && <div className="app-dialog-error" role="alert">{createGroupError}</div>}
                <div className="app-dialog-actions">
                  <button
                    className="app-dialog-cancel"
                    type="button"
                    disabled={creatingGroup}
                    onClick={() => setIsCreateGroupOpen(false)}
                  >
                    Cancel
                  </button>
                  <button className="app-dialog-submit" type="submit" disabled={creatingGroup}>
                    {creatingGroup ? 'Creating…' : 'Create group'}
                  </button>
                </div>
              </form>
            </section>
          </div>
        )}
      </div>
      <nav className="app-bottom-nav" aria-label="Main navigation">
          {[
            { id: 'home', label: 'Home' },
            { id: 'groups', label: 'Group' },
            { id: 'members', label: 'Members' },
          ].map((tab) => {
            const isActive = activeTab === tab.id || (tab.id === 'groups' && activeTab === 'group-detail');
            return (
              <button
                className={`app-bottom-nav-item${isActive ? ' app-bottom-nav-active' : ''}`}
                key={tab.id}
                type="button"
                aria-current={isActive ? 'page' : undefined}
                onClick={() => {
                  setSplitMenuOpen(false);
                  if (tab.id === 'groups' && activeTab === 'group-detail') {
                    router.push('/');
                    return;
                  }
                  setActiveTab(tab.id);
                }}
              >
                <span className="app-bottom-nav-icon">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    {tab.id === 'home' ? (
                      <>
                        <path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z" />
                      </>
                    ) : tab.id === 'groups' ? (
                      <>
                        <rect x="3.5" y="3.5" width="7" height="7" rx="1.5" />
                        <rect x="13.5" y="3.5" width="7" height="7" rx="1.5" />
                        <rect x="3.5" y="13.5" width="7" height="7" rx="1.5" />
                        <rect x="13.5" y="13.5" width="7" height="7" rx="1.5" />
                      </>
                    ) : (
                      <>
                        <circle cx="9" cy="8" r="3" />
                        <path d="M3.5 20a5.5 5.5 0 0 1 11 0" />
                        <path d="M16 5.5a3 3 0 0 1 0 5.8M17 15a5 5 0 0 1 3.5 4.8" />
                      </>
                    )}
                  </svg>
                </span>
                <span>{tab.label}</span>
              </button>
            );
          })}
      </nav>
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
  inviteBar: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 14 },
  codeLine: { fontSize: 12.5, color: 'var(--muted)' },
  invitePrompt: { padding: '10px 12px', marginBottom: 14, borderRadius: 10, background: '#eef6ff', color: '#1C5FD4', fontSize: 13 },
  addRow: { display: 'flex', gap: 8, marginBottom: 16 },
  input: { flex: 1, minWidth: 0, border: '1px solid var(--line)', borderRadius: 14, padding: '13px 15px', fontSize: 15, outline: 'none', background: '#f7f9fc' },
  expenseCategoryRow: { display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 },
  categoryLabel: { flex: 'none', color: 'var(--muted)', fontSize: 13, fontWeight: 700 },
  categorySelect: { flex: 1, minWidth: 0, border: '1px solid var(--line)', borderRadius: 10, padding: '8px 10px', background: '#fff', color: 'var(--ink)', fontSize: 14 },
  expenseCategoryTag: { display: 'inline-flex', marginTop: 4, padding: '3px 8px', borderRadius: 999, background: '#eaf2ff', color: 'var(--blue)', fontSize: 11, fontWeight: 700 },
  memberSection: { marginBottom: 16, padding: 12, border: '1px solid var(--line)', borderRadius: 14, background: '#fff' },
  memberHeading: { marginBottom: 8, fontSize: 13, fontWeight: 800 },
  memberStatus: { color: 'var(--muted)', fontSize: 12 },
  memberError: { color: '#b42318', fontSize: 12 },
  itemSplit: { marginTop: 4, overflowWrap: 'anywhere' },
  input2: { width: '100%', border: '1px solid var(--line)', borderRadius: 12, padding: '12px 14px', fontSize: 15, outline: 'none', background: '#f7f9fc', marginBottom: 10, boxSizing: 'border-box' },
  fieldError: { color: '#b42318', fontSize: 12, margin: '-5px 0 10px' },
  phoneInput: { display: 'flex', alignItems: 'center', gap: 9 },
  phoneCode: { flex: 'none', padding: '12px 13px', marginBottom: 10, border: '1px solid var(--line)', borderRadius: 12, background: '#fff', fontSize: 15, fontWeight: 700 },
  authSwitch: { margin: '16px 0 0', color: '#6b7280', fontSize: 13, textAlign: 'center' },
  authSwitchButton: { border: 'none', padding: 0, background: 'transparent', color: 'var(--blue)', fontSize: 13, fontWeight: 800, cursor: 'pointer' },
  authBtn: { flex: 1, border: 'none', borderRadius: 12, padding: '12px', color: '#fff', fontSize: 15, fontWeight: 800, background: 'linear-gradient(135deg, var(--blue), var(--cyan))', cursor: 'pointer' },
  addBtn: { flex: 'none', width: 48, display: 'grid', placeItems: 'center', borderRadius: 14, border: 'none', color: '#fff', fontSize: 24, fontWeight: 700, background: 'linear-gradient(135deg, var(--blue), var(--cyan))', cursor: 'pointer' },
  list: { display: 'flex', flexDirection: 'column', gap: 10, minHeight: 60 },
  loading: { display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, color: 'var(--muted)', fontSize: 14, padding: '24px 12px' },
  expenseError: { color: '#b42318', fontSize: 14, textAlign: 'center', padding: '24px 12px' },
  actionError: { color: '#b42318', background: '#fff5f4', border: '1px solid #fecdca', borderRadius: 12, fontSize: 14, padding: '10px 12px', marginBottom: 14 },
  actionNotice: { color: '#067647', background: '#ecfdf3', border: '1px solid #abefc6', borderRadius: 12, fontSize: 14, padding: '10px 12px', marginBottom: 14 },
  groupsError: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, color: '#b42318', background: '#fff5f4', border: '1px solid #fecdca', borderRadius: 12, fontSize: 14, padding: '8px 12px', marginBottom: 14 },
  retry: { flex: 'none', border: 'none', borderRadius: 8, padding: '0 10px', color: 'var(--blue)', background: '#fff', fontWeight: 700, cursor: 'pointer' },
  empty: { color: 'var(--muted)', fontSize: 14, textAlign: 'center', padding: '24px 0' },
  emptyExpense: { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, color: 'var(--muted)', fontSize: 14, textAlign: 'center', padding: '24px 12px', border: '1px dashed var(--line)', borderRadius: 16, background: '#f7f9fc' },
  item: { display: 'flex', alignItems: 'center', gap: 12, background: '#f7f9fc', border: '1px solid var(--line)', borderRadius: 16, padding: '12px 14px' },
  itemEmoji: { width: 38, height: 38, borderRadius: 11, display: 'grid', placeItems: 'center', background: '#fff', border: '1px solid var(--line)', fontSize: 19, flex: 'none' },
  itemMain: { flex: 1, minWidth: 0 },
  itemName: { fontWeight: 700, fontSize: 15, overflowWrap: 'anywhere' },
  itemPaid: { color: 'var(--muted)', fontSize: 12.5, marginTop: 1 },
  itemMeta: { fontSize: 11.5, marginTop: 4 },
  itemActions: { display: 'flex', gap: 8, marginTop: 5 },
  itemAction: { border: 'none', borderRadius: 7, padding: '3px 7px', background: 'transparent', color: 'var(--blue)', fontSize: 12, fontWeight: 700, cursor: 'pointer' },
  itemAmount: { fontWeight: 800, fontSize: 15.5, overflowWrap: 'anywhere' },
  editTitle: { width: '100%', minWidth: 0, border: '1px solid var(--line)', borderRadius: 9, padding: '8px 10px', fontSize: 14, background: '#fff' },
  editControls: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 7 },
  editAmount: { width: 115, minWidth: 0, border: '1px solid var(--line)', borderRadius: 9, padding: '7px 9px', fontSize: 13, background: '#fff' },
  total: { textAlign: 'center', marginTop: 20, paddingTop: 16, borderTop: '1px solid var(--line)', fontWeight: 800, fontSize: 16 },
};