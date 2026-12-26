export const DOC_LABELS = {
  PROFILE_PHOTO: 'Your photo',
  IDENTITY_PROOF: 'ID proof (Aadhaar, voter ID or passport)',
  ADDRESS_PROOF: 'Address proof',
  PAN_CARD: 'PAN card',
  BANK_PROOF: 'Bank passbook or cancelled cheque',
  DRIVING_LICENSE: 'Driving licence',
  VEHICLE_RC: 'Vehicle RC',
  VEHICLE_INSURANCE: 'Vehicle insurance',
  VEHICLE_PUC: 'Pollution certificate (PUC)',
  RENTAL_AUTHORIZATION: 'Rental permission letter',
};

export const VEHICLE_LABELS = { SCOOTER: 'Scooter', MOTORCYCLE: 'Motorcycle', VAN: 'Van' };

const REVIEW_LABELS = {
  VERIFIED: 'Approved',
  APPROVED: 'Approved',
  REJECTED: 'Not accepted',
  EXPIRED: 'Expired',
};
export const reviewLabel = (status) => REVIEW_LABELS[status] || 'Being checked';
