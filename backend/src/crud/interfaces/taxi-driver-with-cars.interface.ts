import type {
  TaxiCar,
  TaxiDriver,
  TaxiExtraService,
} from '../../generated/prisma/client.js';

/** Driver row with the nested cars (and their features) included. */
export type TaxiDriverWithCars = TaxiDriver & {
  cars: (TaxiCar & { features: TaxiExtraService[] })[];
};
