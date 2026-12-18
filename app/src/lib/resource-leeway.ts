import type { SorobanDataBuilder, TransactionBuilder } from "@stellar/stellar-sdk";

/**
 * Simulation can underestimate Soroban resources when state changes
 * between simulation and inclusion, especially the first contribution
 * from a new wallet writing fresh contributor entries. A real pool 1
 * payment failed on-chain for exactly that byte-write underestimate.
 *
 * Keep the simulated footprint and auth untouched, but declare modest
 * headroom above the simulated resources and raise the resource-fee cap
 * to match. The transaction total fee is raised by the same amount, so
 * the inclusion fee chosen by the caller is preserved.
 */
export const RESOURCE_LEEWAY = {
  instructionMultiplier: 1.25,
  instructionFlat: 100_000,
  diskReadMultiplier: 1.25,
  diskReadFlatBytes: 4_096,
  writeMultiplier: 2,
  writeFlatBytes: 8_192,
  resourceFeeMultiplier: 1.5,
  resourceFeeFlatStroops: 100_000n,
} as const;

const UINT32_MAX = 0xffff_ffff;

function bumped(value: number, multiplier: number, flat: number): number {
  return Math.min(UINT32_MAX, Math.ceil(value * multiplier) + flat);
}

export function addResourceLeeway(
  builder: TransactionBuilder,
  SorobanDataBuilderCtor: typeof SorobanDataBuilder,
): TransactionBuilder {
  const data = builder.sorobanData;
  if (!data) return builder;

  const { resources, resourceFee } = data;
  const nextResourceFee =
    (resourceFee * 3n + 1n) / 2n + RESOURCE_LEEWAY.resourceFeeFlatStroops;
  const extraFee = nextResourceFee - resourceFee;

  builder.setSorobanData(
    new SorobanDataBuilderCtor(data)
      .setResources(
        bumped(
          resources.instructions,
          RESOURCE_LEEWAY.instructionMultiplier,
          RESOURCE_LEEWAY.instructionFlat,
        ),
        bumped(
          resources.diskReadBytes,
          RESOURCE_LEEWAY.diskReadMultiplier,
          RESOURCE_LEEWAY.diskReadFlatBytes,
        ),
        bumped(
          resources.writeBytes,
          RESOURCE_LEEWAY.writeMultiplier,
          RESOURCE_LEEWAY.writeFlatBytes,
        ),
      )
      .setResourceFee(nextResourceFee)
      .build(),
  );
  builder.baseFee = (BigInt(builder.baseFee) + extraFee).toString();
  return builder;
}
