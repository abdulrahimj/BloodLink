export function sortDonationAppeals(appeals) {
  return [...appeals].sort((left, right) => {
    const statusOrder = Number(Boolean(left.accepted)) - Number(Boolean(right.accepted));
    return statusOrder || right.createdAt.localeCompare(left.createdAt);
  });
}

export function mergeDonationAppeals(current, incoming) {
  const appealsById = new Map(current.map((appeal) => [appeal.id, appeal]));

  for (const appeal of incoming) {
    if (appeal.type !== 'DONATION_APPEAL') continue;
    appealsById.set(appeal.id, { ...appealsById.get(appeal.id), ...appeal });
  }

  return sortDonationAppeals([...appealsById.values()]);
}