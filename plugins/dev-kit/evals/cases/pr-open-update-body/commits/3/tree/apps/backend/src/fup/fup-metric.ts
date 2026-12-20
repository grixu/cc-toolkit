export type FupMetric = { status: 'ok'; bytes: number } | { status: 'unavailable'; reason: 'inventory-unavailable' };

export async function switchDependent(read: () => Promise<number>): Promise<FupMetric> {
  try {
    return { status: 'ok', bytes: await read() };
  } catch (error) {
    if (error instanceof Error && error.name === 'InventoryUnavailableError') {
      return { status: 'unavailable', reason: 'inventory-unavailable' };
    }
    throw error;
  }
}
