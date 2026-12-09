-- Let administrators store their own public avatar URL, like donor accounts.
ALTER TABLE admin ADD COLUMN profile_picture TEXT;
