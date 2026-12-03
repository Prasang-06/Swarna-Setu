// =============================================================================
// AURIVON — MODULE 09B: CUSTOMER ADDRESS SERVICE
// Secure, Tenant-Isolated Delivery Address Management
// =============================================================================

import "server-only";
import { db } from "@/lib/db";
import { NotFoundError, ForbiddenError, ValidationError } from "@/lib/errors/app-error";
import type { CustomerAddressDTO } from "./types";
import type { customerAddressSchema, updateCustomerAddressSchema } from "./schemas";
import { z } from "zod";

function serializeAddress(row: any): CustomerAddressDTO {
  return {
    id: row.id,
    customerId: row.customerId,
    label: row.label,
    recipientName: row.recipientName,
    phone: row.phone,
    alternatePhone: row.alternatePhone,
    addressLine1: row.addressLine1,
    addressLine2: row.addressLine2,
    landmark: row.landmark,
    city: row.city,
    district: row.district,
    state: row.state,
    postalCode: row.postalCode,
    country: row.country,
    isDefault: row.isDefault,
    isArchived: row.isArchived,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listCustomerAddresses(customerId: string): Promise<CustomerAddressDTO[]> {
  const addresses = await db.customerAddress.findMany({
    where: { customerId, isArchived: false },
    orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }],
  });
  return addresses.map(serializeAddress);
}

export async function getCustomerAddressById(
  customerId: string,
  addressId: string
): Promise<CustomerAddressDTO> {
  const address = await db.customerAddress.findFirst({
    where: { id: addressId, customerId, isArchived: false },
  });
  if (!address) {
    throw new NotFoundError("Delivery address not found.");
  }
  return serializeAddress(address);
}

export async function createCustomerAddress(
  customerId: string,
  input: z.infer<typeof customerAddressSchema>
): Promise<CustomerAddressDTO> {
  return db.$transaction(async (tx) => {
    // If this address is set to default, or if it's the customer's first address, make it default
    const existingCount = await tx.customerAddress.count({
      where: { customerId, isArchived: false },
    });

    const shouldBeDefault = input.isDefault || existingCount === 0;

    if (shouldBeDefault) {
      await tx.customerAddress.updateMany({
        where: { customerId, isDefault: true },
        data: { isDefault: false },
      });
    }

    const created = await tx.customerAddress.create({
      data: {
        customerId,
        label: input.label || "Home",
        recipientName: input.recipientName,
        phone: input.phone,
        alternatePhone: input.alternatePhone || null,
        addressLine1: input.addressLine1,
        addressLine2: input.addressLine2 || null,
        landmark: input.landmark || null,
        city: input.city,
        district: input.district || null,
        state: input.state,
        postalCode: input.postalCode,
        country: input.country || "IN",
        isDefault: shouldBeDefault,
      },
    });

    return serializeAddress(created);
  });
}

export async function updateCustomerAddress(
  customerId: string,
  addressId: string,
  input: z.infer<typeof updateCustomerAddressSchema>
): Promise<CustomerAddressDTO> {
  return db.$transaction(async (tx) => {
    const existing = await tx.customerAddress.findFirst({
      where: { id: addressId, customerId, isArchived: false },
    });

    if (!existing) {
      throw new NotFoundError("Delivery address not found.");
    }

    if (input.isDefault) {
      await tx.customerAddress.updateMany({
        where: { customerId, isDefault: true, id: { not: addressId } },
        data: { isDefault: false },
      });
    }

    const updated = await tx.customerAddress.update({
      where: { id: addressId },
      data: {
        label: input.label !== undefined ? input.label : undefined,
        recipientName: input.recipientName !== undefined ? input.recipientName : undefined,
        phone: input.phone !== undefined ? input.phone : undefined,
        alternatePhone: input.alternatePhone !== undefined ? input.alternatePhone : undefined,
        addressLine1: input.addressLine1 !== undefined ? input.addressLine1 : undefined,
        addressLine2: input.addressLine2 !== undefined ? input.addressLine2 : undefined,
        landmark: input.landmark !== undefined ? input.landmark : undefined,
        city: input.city !== undefined ? input.city : undefined,
        district: input.district !== undefined ? input.district : undefined,
        state: input.state !== undefined ? input.state : undefined,
        postalCode: input.postalCode !== undefined ? input.postalCode : undefined,
        country: input.country !== undefined ? input.country : undefined,
        isDefault: input.isDefault !== undefined ? input.isDefault : undefined,
      },
    });

    return serializeAddress(updated);
  });
}

export async function deleteCustomerAddress(
  customerId: string,
  addressId: string
): Promise<void> {
  await db.$transaction(async (tx) => {
    const existing = await tx.customerAddress.findFirst({
      where: { id: addressId, customerId, isArchived: false },
    });

    if (!existing) {
      throw new NotFoundError("Delivery address not found.");
    }

    // Soft delete to maintain immutable order delivery history
    await tx.customerAddress.update({
      where: { id: addressId },
      data: { isArchived: true, isDefault: false },
    });

    // If the deleted address was default, promote the newest remaining address to default
    if (existing.isDefault) {
      const nextDefault = await tx.customerAddress.findFirst({
        where: { customerId, isArchived: false },
        orderBy: { createdAt: "desc" },
      });
      if (nextDefault) {
        await tx.customerAddress.update({
          where: { id: nextDefault.id },
          data: { isDefault: true },
        });
      }
    }
  });
}

export async function setDefaultCustomerAddress(
  customerId: string,
  addressId: string
): Promise<CustomerAddressDTO> {
  return db.$transaction(async (tx) => {
    const existing = await tx.customerAddress.findFirst({
      where: { id: addressId, customerId, isArchived: false },
    });

    if (!existing) {
      throw new NotFoundError("Delivery address not found.");
    }

    await tx.customerAddress.updateMany({
      where: { customerId, isDefault: true },
      data: { isDefault: false },
    });

    const updated = await tx.customerAddress.update({
      where: { id: addressId },
      data: { isDefault: true },
    });

    return serializeAddress(updated);
  });
}
