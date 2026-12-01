'use client';

import { useParams } from 'next/navigation';
import { SplitSmartApp } from '../../page';

export default function GroupPage() {
  const params = useParams();
  const groupId = typeof params.groupId === 'string' ? params.groupId : '';

  return <SplitSmartApp initialGroupId={groupId} initialTab="group-detail" />;
}
