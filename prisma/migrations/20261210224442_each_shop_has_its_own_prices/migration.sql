-- AlterTable
ALTER TABLE "PriceChange" ADD COLUMN     "storeSlug" TEXT;

-- CreateTable
CREATE TABLE "StorePrice" (
    "storeSlug" TEXT NOT NULL,
    "menuItemId" TEXT NOT NULL,
    "priceCents" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StorePrice_pkey" PRIMARY KEY ("storeSlug","menuItemId")
);

-- CreateIndex
CREATE INDEX "StorePrice_menuItemId_idx" ON "StorePrice"("menuItemId");

-- AddForeignKey
ALTER TABLE "StorePrice" ADD CONSTRAINT "StorePrice_menuItemId_fkey" FOREIGN KEY ("menuItemId") REFERENCES "MenuItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;
