import {
  ValidationOptions,
  registerDecorator,
  ValidationArguments,
} from 'class-validator';

export function IsMinStringNumber(
  minValue: number,
  validationOptions?: ValidationOptions,
) {
  return function (object: Object, propertyName: string) {
    registerDecorator({
      name: 'IsMinStringNumber',
      target: object.constructor,
      propertyName: propertyName,
      constraints: [minValue],
      options: validationOptions,
      validator: {
        validate(value: any, args: ValidationArguments) {
          const numberInString = parseInt(value, 10);
          if (!isNaN(numberInString)) {
            return numberInString > minValue;
          }
          return false;
        },
        defaultMessage(args: ValidationArguments) {
          return `${args.property} повинно бути числом у рядковому форматі та більшим за ${minValue}`;
        },
      },
    });
  };
}
