import React, { createContext, useContext, useState, useEffect } from "react";
import { setActiveAuthHeaders } from "../lib/api.js";

const AuthContext = createContext();

export const AuthProvider = ({ children }) => {
  const [users, setUsers] = useState([]);
  const [currentUser, setCurrentUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const fetchUsers = async () => {
    try {
      const res = await fetch("/api/users");
      const json = await res.json();
      if (json.success) {
        setUsers(json.data);
        if (!currentUser) {
          // Default to Admin
          const admin = json.data.find(u => u.role === "Admin") || json.data[0];
          setCurrentUser(admin);
        } else {
          // Refresh current user stats
          const updated = json.data.find(u => u.id === currentUser.id);
          if (updated) setCurrentUser(updated);
        }
      }
    } catch (err) {
      console.error("Failed to fetch users:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setActiveAuthHeaders(currentUser);
  }, [currentUser]);

  useEffect(() => {
    fetchUsers();
  }, []);

  const switchUser = (userId) => {
    const selected = users.find(u => u.id === userId);
    if (selected) {
      setActiveAuthHeaders(selected);
      setCurrentUser(selected);
    }
  };

  return (
    <AuthContext.Provider value={{ users, currentUser, switchUser, refreshUsers: fetchUsers, loading }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
