// Normalize core/v1 Event and events.k8s.io/v1 Event into one shape.
// https://kubernetes.io/docs/reference/kubernetes-api/cluster-resources/event-v1/
export type KEvent = { uid: string; type: string; reason: string; message: string; kind: string; name: string; namespace?: string; /** uid of the object the event is about */ about?: string; count: number; first?: string; last?: string; source?: string };

export function normalizeEvent(e: any): KEvent {
  const regarding = e.regarding ?? e.involvedObject ?? {};
  return {
    uid: e.metadata?.uid ?? `${e.metadata?.name}`,
    type: e.type ?? 'Normal',
    reason: e.reason ?? '',
    message: e.note ?? e.message ?? '',
    kind: regarding.kind ?? '', name: regarding.name ?? '', namespace: regarding.namespace ?? e.metadata?.namespace, about: regarding.uid || undefined,
    count: e.series?.count ?? e.deprecatedCount ?? e.count ?? 1,
    first: e.deprecatedFirstTimestamp ?? e.firstTimestamp ?? e.eventTime ?? e.metadata?.creationTimestamp,
    last: e.series?.lastObservedTime ?? e.deprecatedLastTimestamp ?? e.lastTimestamp ?? e.eventTime ?? e.metadata?.creationTimestamp,
    source: e.reportingController ?? e.source?.component ?? e.deprecatedSource?.component,
  };
}

/** Events of this object, not of an earlier one with the same name. Like `kubectl describe`: the kubelet writes the
 *  node name as uid for Nodes and the manifest hash for static Pods. Without a uid (graph nodes) only the name counts. */
export const eventsFor = (events: KEvent[], kind: string, o: { metadata: { name: string; namespace?: string; uid?: string; annotations?: any } }) =>
  events.filter((e) => e.kind === kind && e.name === o.metadata.name && (!o.metadata.namespace || e.namespace === o.metadata.namespace) // events of cluster-wide objects are stored in "default"
    && (!e.about || !o.metadata.uid || kind === 'Node' || e.about === o.metadata.uid || e.about === o.metadata.annotations?.['kubernetes.io/config.mirror'])).sort((a, b) => String(a.last).localeCompare(String(b.last)));
