export const errorMessageValidation = {
  empty: (val: string) => `${val} is required`,
  type: (val: string, type: string) => `${val} must be ${type}`,
  count: (val: string) => `${val} must contain only numbers`,
  max: (val: string, max: number) =>
    `${val} must be at most ${max} characters`,
  min: (val: string, min: number) =>
    `${val} must be at least ${min} characters`,
  arrayParams: (val: string) => `${val} is missing required fields`,
  containArr: (val: string, contain: string) =>
    `${val} must contain only ${contain}`,
  wrong: "Something went wrong. Please try again later",
  isAlready: (val: string) => `This ${val} already exists`,
  isNotFound: (val: string) => `The ${val} was not found`,
  incorrect: (val: string) => `The ${val} is incorrect`,
  isUsed: (table: string) => `This item is in use by ${table} and cannot be removed`,
  mustEmpty: (val: string) => `The ${val} must be empty`,
  blocked: (param: string) => `The ${param} is blocked`,
  invalidCredentials: "Incorrect username or password",
  currentPasswordRequired: "Enter your current password to make this change",
  passwordUser:
    "Password must be from 6 to 20 characters and contain one uppercase letter, one lowercase letter and one number",
  guestName:
    "Nickname must be from 3 to 16 characters: letters, numbers, dashes or underscores",
  usernameUser:
    "Username must be from 3 to 20 characters and contain only english letters (digits are optional)",
  oldPasswordUser:
    "Old password must be from 6 to 20 characters and contain one uppercase letter, one lowercase letter and one number",
  passwordRoom:
    "Password must be from 4 to 6 characters and contain one uppercase letter and one number",
  imageUserSize:
    "The image must be no larger than 10 MB",
  imageUserType: "The image must be a png, jpg, jpeg or webp file",
  arrayDifferent:
    "The total count does not match the number of items",
};
