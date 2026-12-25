import { ApiError } from "../../helpers/ApiError";
import { fileUploader } from "../../helpers/fileUploaders";

// uploads/customer/<yyyy-mm>/<uuid>.webp — ছবি নতুন করে encode হয় (EXIF/GPS তথ্য বাদ যায়)।
// Order module তৈরি হলে order-এ এই publicId জমা থাকবে; order হয়নি এমন পুরনো ফাইল পরিষ্কারের কাজ তখন বসবে।
const uploadImages = async (files: Express.Multer.File[]) => {
    if (!files.length) throw new ApiError(400, "Please choose at least one image");
    const month = new Date().toISOString().slice(0, 7);
    const uploaded = await Promise.allSettled(files.map((file) => fileUploader.uploadImage(file, { folder: `customer/${month}`, maxWidth: 2400 })));
    const failed = uploaded.find((r) => r.status === "rejected");
    if (failed) {
        // একটা ভুল হলে বাকিগুলোও মুছে দিই
        await Promise.allSettled(uploaded.map((r) => (r.status === "fulfilled" ? fileUploader.deleteImage(r.value.publicId) : null)));
        throw (failed as PromiseRejectedResult).reason;
    }
    return uploaded.map((r) => (r as PromiseFulfilledResult<{ url: string; publicId: string }>).value);
};

export const customizationService = { uploadImages };
