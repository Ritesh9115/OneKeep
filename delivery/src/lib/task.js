// One place that turns a delivery task from the server into what a rider sees.

export const ACTIVE_STATUSES = [
  'ASSIGNED',
  'ACCEPTED',
  'AT_PICKUP',
  'PICKED_UP',
  'IN_TRANSIT',
  'OUT_FOR_DELIVERY',
  'HANDOVER_VERIFIED_PAYMENT_PENDING',
];
export const PROBLEM_STATUSES = ['FAILED', 'EXCEPTION', 'RETURNED_TO_BRANCH'];
const BEFORE_PICKUP = ['ASSIGNED', 'ACCEPTED', 'AT_PICKUP'];

export const STEPS = ['Go to shop', 'Pick up', 'On the way', 'Hand over'];

const STATUS_LABELS = {
  ASSIGNED: 'New order',
  ACCEPTED: 'Go to shop',
  AT_PICKUP: 'At the shop',
  PICKED_UP: 'Picked up',
  IN_TRANSIT: 'On the way',
  OUT_FOR_DELIVERY: 'On the way',
  HANDOVER_VERIFIED_PAYMENT_PENDING: 'Collect payment',
  DELIVERED: 'Delivered',
  FAILED: 'Not delivered',
  EXCEPTION: 'Problem reported',
  RETURNED_TO_BRANCH: 'Returned to shop',
  CANCELLED: 'Cancelled',
};

const STEP_INDEX = {
  ASSIGNED: 0,
  ACCEPTED: 0,
  AT_PICKUP: 1,
  PICKED_UP: 2,
  IN_TRANSIT: 2,
  OUT_FOR_DELIVERY: 3,
  HANDOVER_VERIFIED_PAYMENT_PENDING: 3,
  DELIVERED: 4,
};

export const isActive = (task) => ACTIVE_STATUSES.includes(task?.taskStatus);
export const statusLabel = (status) => STATUS_LABELS[status] || 'In progress';
export const stepIndex = (status) => STEP_INDEX[status] ?? 0;
export const isHeadingToShop = (task) => BEFORE_PICKUP.includes(task?.taskStatus);
export const rupees = (value) =>
  `₹${Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

const joined = (...parts) => parts.filter(Boolean).join(', ');
const toPoint = (lat, lng) => {
  if (lat == null || lng == null || lat === '' || lng === '') return null;
  const latitude = Number(lat);
  const longitude = Number(lng);
  return Number.isFinite(latitude) && Number.isFinite(longitude) ? { latitude, longitude } : null;
};

export function shopOf(task) {
  const snapshot = task?.pickupAddressSnapshot || {};
  return {
    name: task?.vendor?.name || snapshot.vendorName || snapshot.name || snapshot.branchName || 'Shop',
    address: task?.vendor?.branch || joined(snapshot.addressLine1, snapshot.city, snapshot.postalCode),
    phone: task?.vendor?.phone || null,
    point:
      toPoint(task?.vendor?.latitude, task?.vendor?.longitude) ||
      toPoint(task?.pickupLatitude, task?.pickupLongitude) ||
      toPoint(snapshot.latitude, snapshot.longitude),
  };
}

export function customerOf(task) {
  const snapshot = task?.dropAddressSnapshot || {};
  return {
    name: task?.customer?.name || snapshot.recipientName || snapshot.fullName || snapshot.name || 'Customer',
    address:
      task?.customer?.address ||
      joined(snapshot.addressLine1, snapshot.addressLine2, snapshot.landmark, snapshot.city, snapshot.postalCode) ||
      'Address not available',
    note: task?.customer?.instructions || snapshot.deliveryInstructions || snapshot.instructions || '',
    maskedPhone: task?.customer?.maskedPhone || snapshot.maskedCustomerPhone || null,
    point:
      toPoint(task?.customer?.latitude, task?.customer?.longitude) ||
      toPoint(task?.deliveryLatitude, task?.deliveryLongitude) ||
      toPoint(snapshot.latitude, snapshot.longitude),
  };
}

export function orderNumberOf(task) {
  const order = task?.shipment?.vendorOrder;
  return task?.vendorOrderNumber || order?.vendorOrderNumber || order?.orderNumber || task?.taskNumber || '';
}

export function orderTotalOf(task) {
  return Number(task?.orderTotal ?? task?.shipment?.vendorOrder?.totalAmount ?? 0);
}

/** Unknown payment state counts as unpaid: a rider must never be told an unpaid order is settled. */
export function needsPayment(task) {
  const status = task?.paymentStatus || task?.shipment?.vendorOrder?.paymentStatus;
  if (status) return status !== 'PAID';
  return (task?.paymentMethod || task?.paymentMode) !== 'PREPAID';
}

/** Google Maps finds the rider's own position, so only the next stop is sent. */
export function directionsUrl(task) {
  const stop = isHeadingToShop(task) ? shopOf(task) : customerOf(task);
  const destination = stop.point ? `${stop.point.latitude},${stop.point.longitude}` : stop.address;
  if (!destination || destination === 'Address not available') return null;
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}&travelmode=two-wheeler`;
}
