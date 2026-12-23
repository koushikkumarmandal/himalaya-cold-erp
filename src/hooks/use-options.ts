"use client";

import { useApi } from "@/hooks/use-api";

export type FarmerOption = { id: number; code: string; name: string; mobile: string; village: string | null; district: string | null };
export type SeasonOption = {
  id: number; name: string; status: string; isCurrent: boolean; startDate: string; endDate: string; bondPrefix: string;
  storageRatePerPacket: number; loadingChargePerPacket: number; unloadingChargePerPacket: number;
};
export type ShedOption = { id: number; code: string; name: string; capacityPackets: number; capacityKg: number; isActive: boolean };
export type ChamberOption = { id: number; shedId: number; code: string; name: string; capacityPackets: number; capacityKg: number };
export type LocationOption = { id: number; chamberId: number; floor: string; rowLabel: string; capacityPackets: number; capacityKg: number };
export type FarmerBondOption = {
  id: number; bondNumber: string; variety: string; status: string; packetCount: number; receivedPackets: number; remainingPackets: number;
  releasedPackets: number; packetWeightKg: number; seasonId: number; seasonName: string; invoiceId: number | null; invoiceNumber: string | null;
  invoiceBalance: number | null; shedId: number | null; chamberId: number | null;
};

export function useOptionList<T>(type: string, extra = "") {
  return useApi<T[]>(`/api/options?type=${type}${extra ? `&${extra}` : ""}`);
}
export const useFarmerOptions = () => useOptionList<FarmerOption>("farmers");
export const useSeasonOptions = () => useOptionList<SeasonOption>("seasons");
export const useShedOptions = () => useOptionList<ShedOption>("sheds");
export const useChamberOptions = (shedId?: number | string) => useOptionList<ChamberOption>("chambers", shedId ? `shedId=${shedId}` : "");
export const useLocationOptions = (chamberId?: number | string) => useOptionList<LocationOption>("locations", chamberId ? `chamberId=${chamberId}` : "");
export const useFarmerBondOptions = (farmerId?: number | string) => useOptionList<FarmerBondOption>("farmerBonds", farmerId ? `farmerId=${farmerId}` : "");
