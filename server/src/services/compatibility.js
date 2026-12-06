// ABO/Rh red-cell compatibility: which donor groups can give to each recipient group.
export const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

const CAN_RECEIVE_FROM = {
  'A+': ['A+', 'A-', 'O+', 'O-'],
  'A-': ['A-', 'O-'],
  'B+': ['B+', 'B-', 'O+', 'O-'],
  'B-': ['B-', 'O-'],
  'AB+': ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'],
  'AB-': ['A-', 'B-', 'AB-', 'O-'],
  'O+': ['O+', 'O-'],
  'O-': ['O-'],
};

export function donorsFor(recipientGroup) {
  const list = CAN_RECEIVE_FROM[recipientGroup];
  if (!list) throw new Error(`Unknown blood group: ${recipientGroup}`);
  return list;
}

export function canDonate(donorGroup, recipientGroup) {
  return donorsFor(recipientGroup).includes(donorGroup);
}

export function isBloodGroup(value) {
  return BLOOD_GROUPS.includes(value);
}
